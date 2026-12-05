import type { ClientSession } from "mongoose";
import type { z } from "zod";
import { Expense } from "../models/expense.model";
import { InventoryMovement } from "../models/inventory-movement.model";
import { Material } from "../models/material.model";
import { MaterialRequest } from "../models/material-request.model";
import { Project } from "../models/project.model";
import { HttpError } from "../middleware/error.middleware";
import type { manualExpenseInput } from "../utils/finance-validation";
import { recordActivity } from "./activity.service";
import {
  isDuplicateKey,
  operationProjectScope,
} from "./operations-access.service";
import {
  requireProject,
  tenantId,
  withProjectWrite,
  workScope,
  type ProjectActor,
} from "./project-access.service";
import { publishChange } from "./realtime.service";

type Movement = InstanceType<typeof InventoryMovement>;
type ManualInput = z.infer<typeof manualExpenseInput>;
type ExpenseRecord = InstanceType<typeof Expense>;

function consumptionExpense(movement: Movement) {
  const {
    projectId,
    organizationId,
    performedBy,
    unitCostPaise,
    quantity,
    createdAt,
  } = movement;
  if (
    !projectId ||
    !movement.materialRequestId ||
    !performedBy ||
    !createdAt ||
    !Number.isSafeInteger(quantity) ||
    quantity <= 0 ||
    unitCostPaise == null ||
    !Number.isSafeInteger(unitCostPaise) ||
    unitCostPaise < 0 ||
    movement.stockDelta !== -quantity ||
    movement.reservedDelta !== -quantity
  ) {
    throw new HttpError(
      409,
      "Consumption movement has invalid project or cost data",
    );
  }
  const amountPaise = quantity * unitCostPaise;
  if (!Number.isSafeInteger(amountPaise))
    throw new HttpError(
      409,
      "Consumption cost exceeds the supported monetary range",
    );
  if (!amountPaise) return null;
  return {
    organizationId,
    projectId,
    recordedBy: performedBy,
    expenseDate: createdAt,
    amountPaise,
    category: "material" as const,
    sourceType: "material_consumption" as const,
    sourceId: movement._id,
    description: `Material consumption (${quantity} units)`,
  };
}

export async function recordConsumptionExpense(
  movement: Movement,
  session: ClientSession,
) {
  const expense = consumptionExpense(movement);
  if (expense) await new Expense(expense).save({ session });
}

export async function reconcileConsumptionExpenses(
  organizationId?: Movement["organizationId"],
) {
  let inserted = 0;
  const issues: string[] = [];
  for await (const movement of InventoryMovement.find({
    type: "consumption",
    ...(organizationId ? { organizationId } : {}),
  }).cursor({ batchSize: 100 })) {
    try {
      const expense = consumptionExpense(movement);
      if (!expense) continue;
      const { sourceId, sourceType, projectId, organizationId } = expense;
      const [project, material, request] = await Promise.all([
        Project.exists({ _id: projectId, organizationId }),
        Material.exists({ _id: movement.materialId, organizationId }),
        MaterialRequest.exists({
          _id: movement.materialRequestId,
          materialId: movement.materialId,
          projectId,
          organizationId,
        }),
      ]);
      if (!project || !material || !request) {
        issues.push(
          `Movement ${movement.id} has inconsistent project, material or request references`,
        );
        continue;
      }
      const existing = await Expense.findOne({
        sourceId,
        sourceType,
        organizationId,
      }).select("amountPaise projectId expenseDate");
      if (existing) {
        if (
          existing.amountPaise !== expense.amountPaise ||
          !existing.projectId.equals(projectId) ||
          +existing.expenseDate !== +expense.expenseDate
        ) {
          issues.push(
            `Movement ${movement.id} disagrees with its recorded expense`,
          );
        }
        continue;
      }
      const result = await Expense.updateOne(
        { sourceId, sourceType, organizationId },
        {
          $setOnInsert: {
            ...expense,
            createdAt: new Date(),
            updatedAt: new Date(),
          },
        },
        { upsert: true, timestamps: false, runValidators: true },
      ).catch((error) => {
        if (!isDuplicateKey(error)) throw error;
      });
      inserted += result?.upsertedCount ?? 0;
    } catch (error) {
      if (!(error instanceof HttpError)) throw error;
      issues.push(`Movement ${movement.id}: ${error.message}`);
    }
  }
  return { inserted, issues };
}

function replay(existing: ExpenseRecord, input: ManualInput) {
  if (
    !existing.projectId.equals(input.projectId) ||
    existing.amountPaise !== input.amountPaise ||
    existing.category !== input.category ||
    existing.description !== input.description ||
    (existing.referenceNumber ?? "") !== input.referenceNumber ||
    +existing.expenseDate !== +input.expenseDate
  ) {
    throw new HttpError(
      409,
      "This expense key was already used with different details",
    );
  }
  return { expense: existing, created: false };
}

export async function createManualExpense(
  actor: ProjectActor,
  input: ManualInput,
) {
  const key = {
    organizationId: tenantId(actor),
    recordedBy: actor._id,
    idempotencyKey: input.idempotencyKey,
  };
  try {
    const result = await withProjectWrite(
      actor,
      input.projectId,
      async (project, session) => {
        const existing = await Expense.findOne(key).session(session);
        if (existing) return replay(existing, input);
        const expense = await new Expense({
          ...input,
          ...workScope(project),
          ...key,
          sourceType: "manual",
        }).save({ session });
        await recordActivity(actor, "expense.created", expense, session);
        return { expense, created: true };
      },
    );
    if (result.created) publishExpenseChange(result.expense);
    return result;
  } catch (error) {
    if (!isDuplicateKey(error)) throw error;
    await requireProject(actor, input.projectId);
    const existing = await Expense.findOne(key);
    if (!existing) throw error;
    return replay(existing, input);
  }
}

export async function voidManualExpense(
  actor: ProjectActor,
  id: string,
  reason: string,
) {
  const initial = await Expense.findOne({
    ...(await operationProjectScope(actor)),
    _id: id,
  }).select("projectId");
  if (!initial) throw new HttpError(404, "Expense not found");
  const expense = await withProjectWrite(
    actor,
    initial.projectId,
    async (project, session) => {
      const scope = workScope(project);
      const updated = await Expense.findOneAndUpdate(
        {
          ...scope,
          _id: id,
          sourceType: "manual",
          voidedAt: { $exists: false },
        },
        {
          $set: {
            voidedAt: new Date(),
            voidedBy: actor._id,
            voidReason: reason,
          },
        },
        { returnDocument: "after", session, runValidators: true },
      );
      if (!updated)
        throw new HttpError(409, "Only an active manual expense can be voided");
      await recordActivity(actor, "expense.voided", updated, session);
      return updated;
    },
  );
  publishExpenseChange(expense);
  return expense;
}

function publishExpenseChange(expense: ExpenseRecord) {
  publishChange("finance", expense);
  publishChange("activity", {
    organizationId: expense.organizationId,
    projectId: expense.projectId,
    resourceType: "expense",
  });
}

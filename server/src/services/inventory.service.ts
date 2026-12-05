import { recordConsumptionExpense } from "./expense.service";
import { recordActivity } from "./activity.service";
import { notifyApproval, publishNotifications } from "./notification.service";
import { publishChange } from "./realtime.service";
import mongoose, { type ClientSession, type Types } from "mongoose";
import type { z } from "zod";
import { HttpError } from "../middleware/error.middleware";
import { Approval } from "../models/approval.model";
import {
  InventoryMovement,
  type MovementType,
} from "../models/inventory-movement.model";
import { Material } from "../models/material.model";
import { MaterialRequest } from "../models/material-request.model";
import { UserRole } from "../types/auth";
import {
  materialCreate,
  materialUpdate,
  requestCreate,
  stockAdjustment,
} from "../utils/operations-validation";
import { createApproval } from "./approval-record.service";
import { isDuplicateKey } from "./operations-access.service";
import {
  projectManagers,
  requireProject,
  tenantId,
  withProjectWrite,
  workScope,
  type ProjectActor,
  type WorkScope,
} from "./project-access.service";

type MaterialDoc = InstanceType<typeof Material>;
type RequestDoc = InstanceType<typeof MaterialRequest>;
type RequestInput = z.infer<typeof requestCreate>;
const availableExpression = {
  $subtract: ["$stockQuantity", "$reservedQuantity"],
};

type Movement = {
  type: MovementType;
  quantity: number;
  stockDelta: number;
  reservedDelta: number;
  reason: string;
  performedBy: Types.ObjectId;
  projectId?: Types.ObjectId;
  materialRequestId?: Types.ObjectId;
  operationKey?: string;
};

function recordMovement(
  material: MaterialDoc,
  movement: Movement,
  session: ClientSession,
) {
  return new InventoryMovement({
    organizationId: material.organizationId,
    materialId: material._id,
    stockAfter: material.stockQuantity,
    reservedAfter: material.reservedQuantity,
    unitCostPaise: material.unitCostPaise,
    ...movement,
  }).save({ session });
}

export function remainingReservation(
  request: Pick<
    RequestDoc,
    "quantity" | "consumedQuantity" | "releasedQuantity"
  >,
) {
  return request.quantity - request.consumedQuantity - request.releasedQuantity;
}

export function createMaterial(
  actor: ProjectActor,
  input: z.infer<typeof materialCreate>,
) {
  return mongoose.connection.transaction(async (session) => {
    const material = await new Material({
      ...input,
      organizationId: tenantId(actor),
      createdBy: actor._id,
    }).save({ session });
    if (input.stockQuantity > 0) {
      await recordMovement(
        material,
        {
          type: "stock_in",
          quantity: input.stockQuantity,
          stockDelta: input.stockQuantity,
          reservedDelta: 0,
          reason: "Opening stock",
          performedBy: actor._id,
        },
        session,
      );
    }
    await recordActivity(actor, "material.created", material, session);
    return material;
  });
}

export function updateMaterial(
  actor: ProjectActor,
  id: string,
  input: z.infer<typeof materialUpdate>,
) {
  return mongoose.connection.transaction(async (session) => {
    const filter = { organizationId: tenantId(actor), _id: id };
    const material = await Material.findOneAndUpdate(
      filter,
      { $inc: { revision: 1 } },
      { returnDocument: "after", session, timestamps: false },
    );
    if (!material) throw new HttpError(404, "Material not found");
    if (input.unit !== undefined && input.unit !== material.unit) {
      if (
        material.reservedQuantity ||
        (await InventoryMovement.exists({
          organizationId: material.organizationId,
          materialId: material._id,
        }).session(session))
      )
        throw new HttpError(
          409,
          "The base unit is fixed once inventory activity exists",
        );
    }
    material.set(input);
    return material.save({ session });
  });
}

export async function changeMaterialStatus(
  actor: ProjectActor,
  id: string,
  isActive: boolean,
) {
  const filter = { _id: id, organizationId: tenantId(actor) };
  const result = await Material.findOneAndUpdate(
    { ...filter, ...(!isActive && { reservedQuantity: 0 }) },
    { $set: { isActive } },
    { returnDocument: "after" },
  );
  if (result) return result;
  if (!(await Material.exists(filter)))
    throw new HttpError(404, "Material not found");
  throw new HttpError(
    409,
    "Release or consume outstanding reservations before deactivating this material",
  );
}

function matchingMovement(
  existing: InstanceType<typeof InventoryMovement>,
  input: Movement,
) {
  const sameRequest =
    (existing.materialRequestId?.toString() ?? null) ===
    (input.materialRequestId?.toString() ?? null);
  if (
    !sameRequest ||
    existing.type !== input.type ||
    existing.stockDelta !== input.stockDelta ||
    existing.quantity !== input.quantity ||
    existing.reason !== input.reason
  ) {
    throw new HttpError(
      409,
      "This operation key was already used with different details",
    );
  }
}

export async function adjustStock(
  actor: ProjectActor,
  id: string,
  input: z.infer<typeof stockAdjustment>,
) {
  const stockDelta =
    input.direction === "in" ? input.quantity : -input.quantity;
  const filter = { organizationId: tenantId(actor), _id: id };
  const movement: Movement = {
    type: input.type ?? (stockDelta > 0 ? "stock_in" : "stock_out"),
    stockDelta,
    reservedDelta: 0,
    quantity: input.quantity,
    reason: input.reason,
    performedBy: actor._id,
    operationKey: input.operationKey,
  };
  const replayFilter = {
    organizationId: filter.organizationId,
    materialId: id,
    performedBy: actor._id,
    operationKey: input.operationKey,
  };
  try {
    const { material, changed } = await mongoose.connection.transaction(
      async (session) => {
        if (input.operationKey) {
          const prior =
            await InventoryMovement.findOne(replayFilter).session(session);
          if (prior) {
            matchingMovement(prior, movement);
            return {
              material: await Material.findOne(filter)
                .session(session)
                .orFail(),
              changed: false,
            };
          }
        }
        const condition =
          stockDelta < 0
            ? { $gte: [availableExpression, input.quantity] }
            : {
                $lte: [
                  "$stockQuantity",
                  Number.MAX_SAFE_INTEGER - input.quantity,
                ],
              };
        const material = await Material.findOneAndUpdate(
          { ...filter, isActive: true, $expr: condition },
          { $inc: { stockQuantity: stockDelta } },
          { returnDocument: "after", session },
        );
        if (!material) {
          const current = await Material.findOne(filter).session(session);
          if (!current) throw new HttpError(404, "Material not found");
          if (!current.isActive)
            throw new HttpError(409, "This material is inactive");
          throw new HttpError(
            409,
            stockDelta < 0
              ? "Insufficient unreserved stock for this adjustment"
              : "The adjustment exceeds the safe stock limit",
          );
        }
        await recordMovement(material, movement, session);
        await recordActivity(
          actor,
          "material.stock_adjusted",
          material,
          session,
        );
        return { material, changed: true };
      },
    );
    if (changed) {
      publishChange("inventory", material);
      publishChange("activity", {
        organizationId: material.organizationId,
        resourceType: "material",
      });
    }
    return material;
  } catch (error) {
    if (!input.operationKey || !isDuplicateKey(error)) throw error;
    const prior = await InventoryMovement.findOne(replayFilter);
    if (!prior) throw error;
    matchingMovement(prior, movement);
    return Material.findOne(filter).orFail();
  }
}

function matchRequest(existing: RequestDoc, input: RequestInput) {
  if (
    !existing.projectId.equals(input.projectId) ||
    !existing.materialId.equals(input.materialId) ||
    existing.quantity !== input.quantity ||
    existing.purpose !== input.purpose ||
    existing.requiredDate.getTime() !== input.requiredDate.getTime()
  ) {
    throw new HttpError(
      409,
      "This idempotency key was already used with different request details",
    );
  }
  return { request: existing, created: false };
}

export async function submitMaterialRequest(
  actor: ProjectActor,
  input: RequestInput,
) {
  const key = {
    organizationId: tenantId(actor),
    requestedBy: actor._id,
    idempotencyKey: input.idempotencyKey,
  };
  try {
    const result = await withProjectWrite(
      actor,
      input.projectId,
      async (project, session) => {
        const prior = await MaterialRequest.findOne(key).session(session);
        if (prior) return matchRequest(prior, input);
        // Different projects share this material. The write predicate enforces availability across transactions.
        const material = await Material.findOneAndUpdate(
          {
            _id: input.materialId,
            organizationId: project.organizationId,
            isActive: true,
            $expr: { $gte: [availableExpression, input.quantity] },
          },
          { $inc: { reservedQuantity: input.quantity } },
          { returnDocument: "after", session },
        );
        if (!material) {
          const existing = await Material.findOne({
            _id: input.materialId,
            organizationId: project.organizationId,
          }).session(session);
          if (!existing) throw new HttpError(404, "Material not found");
          if (!existing.isActive)
            throw new HttpError(409, "This material is inactive");
          throw new HttpError(
            409,
            "Insufficient available stock for this material request",
          );
        }
        const scope = workScope(project);
        const request = await new MaterialRequest({
          ...input,
          ...scope,
          requestedBy: actor._id,
        }).save({ session });
        const approval = await createApproval(
          scope,
          "material_request",
          request._id,
          actor._id,
          session,
        );
        await recordMovement(
          material,
          {
            projectId: project._id,
            materialRequestId: request._id,
            type: "reservation",
            quantity: input.quantity,
            stockDelta: 0,
            reservedDelta: input.quantity,
            reason: input.purpose,
            performedBy: actor._id,
          },
          session,
        );
        await recordActivity(
          actor,
          "material_request.reserved",
          request,
          session,
        );
        const notified = await notifyApproval(approval, undefined, session);
        return { request, created: true as const, approval, notified };
      },
    );
    if ("approval" in result && result.approval) {
      const { approval, request, notified } = result;
      publishChange("approval", approval);
      publishChange("inventory", { organizationId: request.organizationId });
      publishChange("activity", {
        organizationId: request.organizationId,
        projectId: request.projectId,
        resourceType: "material_request",
      });
      publishNotifications(approval, notified);
    }
    return { request: result.request, created: result.created };
  } catch (error) {
    if (!isDuplicateKey(error)) throw error;
    const prior = await MaterialRequest.findOne(key);
    if (!prior) throw error;
    await requireProject(actor, input.projectId);
    return matchRequest(prior, input);
  }
}

async function lowerReservation(
  request: RequestDoc,
  movement: Movement,
  session: ClientSession,
) {
  const material = await Material.findOneAndUpdate(
    {
      _id: request.materialId,
      organizationId: request.organizationId,
      reservedQuantity: { $gte: movement.quantity },
      stockQuantity: { $gte: movement.quantity },
    },
    {
      $inc: {
        stockQuantity: movement.stockDelta,
        reservedQuantity: movement.reservedDelta,
      },
    },
    { returnDocument: "after", session },
  );
  if (!material)
    throw new HttpError(
      409,
      "The inventory reservation is no longer consistent with this request",
    );
  return recordMovement(material, movement, session);
}

export async function applyMaterialDecision(
  scope: WorkScope,
  id: Types.ObjectId,
  decision: "approved" | "rejected",
  actorId: Types.ObjectId,
  comment: string,
  session: ClientSession,
) {
  const request = await MaterialRequest.findOne({
    ...scope,
    _id: id,
    status: "pending_approval",
  }).session(session);
  if (!request)
    throw new HttpError(
      409,
      "The material request is no longer pending approval",
    );
  if (decision === "rejected") {
    const quantity = remainingReservation(request);
    await lowerReservation(
      request,
      {
        projectId: scope.projectId,
        materialRequestId: request._id,
        type: "reservation_release",
        quantity,
        stockDelta: 0,
        reservedDelta: -quantity,
        reason: comment,
        performedBy: actorId,
      },
      session,
    );
    request.releasedQuantity += quantity;
  } else {
    const material = await Material.exists({
      _id: request.materialId,
      organizationId: scope.organizationId,
      reservedQuantity: { $gte: remainingReservation(request) },
      isActive: true,
    }).session(session);
    if (!material)
      throw new HttpError(
        409,
        "The material request no longer has a valid reservation",
      );
  }
  request.status = decision;
  await request.save({ session });
}

export async function changeReservation(
  actor: ProjectActor,
  id: string,
  action: "cancel" | "consume" | "release",
  input: { reason?: string; quantity?: number; operationKey?: string },
) {
  const initial = await MaterialRequest.findOne({
    _id: id,
    organizationId: tenantId(actor),
  }).select("projectId");
  if (!initial) throw new HttpError(404, "Material request not found");
  const { request, changed, cancelled, notified } = await withProjectWrite(
    actor,
    initial.projectId,
    async (project, session) => {
      const scope = workScope(project);
      const request = await MaterialRequest.findOne({
        ...scope,
        _id: id,
      }).session(session);
      if (!request) throw new HttpError(404, "Material request not found");
      const manager = projectManagers.includes(actor.role);
      if (
        !manager &&
        (action !== "cancel" ||
          actor.role !== UserRole.SITE_ENGINEER ||
          !request.requestedBy.equals(actor._id))
      ) {
        throw new HttpError(
          403,
          "You cannot perform this material request action",
        );
      }

      const consumes = action === "consume";
      const remaining = remainingReservation(request);
      const quantity = consumes ? (input.quantity ?? 0) : remaining;
      const reason =
        input.reason ||
        (action === "cancel"
          ? "Pending request cancelled"
          : "Recorded material consumption");
      const movement: Movement = {
        projectId: project._id,
        materialRequestId: request._id,
        performedBy: actor._id,
        type: consumes ? "consumption" : "reservation_release",
        quantity,
        stockDelta: consumes ? -quantity : 0,
        reservedDelta: -quantity,
        reason,
        operationKey: input.operationKey,
      };
      if (input.operationKey) {
        const prior = await InventoryMovement.findOne({
          organizationId: scope.organizationId,
          materialId: request.materialId,
          performedBy: actor._id,
          operationKey: input.operationKey,
        }).session(session);
        if (prior) {
          matchingMovement(prior, movement);
          return { request, changed: false, cancelled: null, notified: [] };
        }
      }

      let cancelled = null;
      let notified: Types.ObjectId[] = [];
      if (action === "cancel") {
        if (request.status !== "pending_approval")
          throw new HttpError(409, "Only a pending request can be cancelled");
        const time = new Date();
        cancelled = await Approval.findOneAndUpdate(
          {
            ...scope,
            type: "material_request",
            resourceId: request._id,
            status: "pending",
          },
          {
            $set: {
              status: "cancelled",
              reviewedBy: actor._id,
              reviewedAt: time,
              reviewerComment: reason,
            },
            $push: {
              history: {
                action: "cancelled",
                previousStatus: "pending",
                newStatus: "cancelled",
                actorId: actor._id,
                comment: reason,
                timestamp: time,
              },
            },
          },
          { session, returnDocument: "after" },
        );
        if (!cancelled)
          throw new HttpError(409, "The pending approval is unavailable");
        if (!cancelled.requestedBy.equals(actor._id))
          notified = await notifyApproval(cancelled, "cancelled", session);
      } else if (!["approved", "partially_consumed"].includes(request.status)) {
        throw new HttpError(
          409,
          "Only an approved request with an outstanding reservation can be consumed or released",
        );
      }
      if (quantity <= 0 || quantity > remaining)
        throw new HttpError(
          409,
          "The quantity exceeds the remaining reservation",
        );
      const recordedMovement = await lowerReservation(
        request,
        movement,
        session,
      );
      if (consumes) {
        await recordConsumptionExpense(recordedMovement, session);
        request.consumedQuantity += quantity;
      } else request.releasedQuantity += quantity;
      request.status =
        action === "cancel"
          ? "cancelled"
          : action === "release"
            ? "released"
            : remainingReservation(request) === 0
              ? "consumed"
              : "partially_consumed";
      await request.save({ session });
      const activity = {
        cancel: "cancelled",
        consume: "consumed",
        release: "reservation_released",
      }[action];
      await recordActivity(
        actor,
        "material_request." + activity,
        request,
        session,
      );
      return { request, changed: true, cancelled, notified };
    },
  );
  if (changed) {
    publishChange("inventory", { organizationId: request.organizationId });
    if (action === "consume") publishChange("finance", request);
    publishChange("activity", {
      organizationId: request.organizationId,
      projectId: request.projectId,
      resourceType: "material_request",
    });
    if (cancelled) {
      publishChange("approval", cancelled);
      publishNotifications(cancelled, notified);
    }
  }
  return request;
}

import mongoose, { Types } from "mongoose";
import { Expense, expenseCategories } from "../models/expense.model";
import { ContractorInvoice } from "../models/contractor-invoice.model";
import { Project } from "../models/project.model";
import { HttpError } from "../middleware/error.middleware";
import { organizationScope } from "./operations-access.service";
import {
  canViewBudget,
  projectScope,
  type ProjectActor,
} from "./project-access.service";

export async function reportProjects(
  actor: ProjectActor,
  input: { projectId?: string; organizationId?: string },
) {
  organizationScope(actor, input.organizationId);
  const projects = await Project.find({
    ...projectScope(actor),
    ...(input.organizationId ? { organizationId: input.organizationId } : {}),
    ...(input.projectId ? { _id: input.projectId } : {}),
  })
    .select(
      canViewBudget(actor)
        ? "name organizationId status budget teamMembers"
        : "name organizationId status teamMembers",
    )
    .sort({ name: 1, _id: 1 })
    .lean();
  if (input.projectId && !projects.length)
    throw new HttpError(404, "Project not found");
  return projects;
}

type ReportProjects = Awaited<ReturnType<typeof reportProjects>>;
export function reportScope(projects: ReportProjects) {
  const organizations = new Map<
    string,
    { organizationId: Types.ObjectId; projectIds: Types.ObjectId[] }
  >();
  for (const project of projects) {
    const key = String(project.organizationId);
    const scope = organizations.get(key) ?? {
      organizationId: project.organizationId,
      projectIds: [],
    };
    scope.projectIds.push(project._id);
    organizations.set(key, scope);
  }
  return {
    organizationId: {
      $in: [...organizations.values()].map((scope) => scope.organizationId),
    },
    projectId: { $in: projects.map((project) => project._id) },
    // With global access, independent ID lists would also accept mismatched tenant/project pairs.
    ...(organizations.size > 1
      ? {
          $or: [...organizations.values()].map((scope) => ({
            organizationId: scope.organizationId,
            projectId: { $in: scope.projectIds },
          })),
        }
      : {}),
  };
}

// Use exact integral sums in MongoDB and reject totals outside the JSON number contract.
export const moneySum = (field: string | object) => ({
  $sum: { $toDecimal: { $toLong: field } },
});
export const invoiceOutstanding = {
  $subtract: ["$amountPaise", { $ifNull: ["$paidAmountPaise", 0] }],
};

export function safeMoney(value: number | Types.Decimal128) {
  const number = Number(value);
  if (!Number.isSafeInteger(number))
    throw new HttpError(
      409,
      "Financial total exceeds the supported monetary range",
    );
  return number;
}

export async function financialSummaries(projects: ReportProjects) {
  const scope = reportScope(projects);
  if (!projects.length) return [];
  // Read both sides of a payment from one snapshot so concurrent writes cannot inflate the committed cost.
  const { expenses, commitments } = await mongoose.connection.transaction(
    async (session) => {
      const expenses = await Expense.aggregate<{
        _id: {
          projectId: Types.ObjectId;
          category: (typeof expenseCategories)[number];
        };
        total: Types.Decimal128;
      }>([
        { $match: { ...scope, voidedAt: { $exists: false } } },
        {
          $group: {
            _id: { projectId: "$projectId", category: "$category" },
            total: moneySum("$amountPaise"),
          },
        },
      ]).session(session);
      const commitments = await ContractorInvoice.aggregate<{
        _id: Types.ObjectId;
        outstanding: Types.Decimal128;
      }>([
        { $match: { ...scope, status: "approved" } },
        {
          $group: {
            _id: "$projectId",
            outstanding: moneySum(invoiceOutstanding),
          },
        },
      ]).session(session);
      return { expenses, commitments };
    },
    { readConcern: { level: "snapshot" }, writeConcern: { w: "majority" } },
  );
  const categories = new Map<string, Map<string, number>>();
  for (const expense of expenses) {
    const id = String(expense._id.projectId);
    const breakdown = categories.get(id) ?? new Map<string, number>();
    breakdown.set(expense._id.category, safeMoney(expense.total));
    categories.set(id, breakdown);
  }
  const pending = new Map(
    commitments.map((row) => [String(row._id), safeMoney(row.outstanding)]),
  );
  return projects.map((project) => {
    const id = String(project._id);
    const breakdown = categories.get(id);
    const materialExpensesPaise = breakdown?.get("material") ?? 0;
    const contractorExpensesPaise = breakdown?.get("contractor") ?? 0;
    const actualExpensesPaise = safeMoney(
      [...(breakdown?.values() ?? [])].reduce(
        (total, amount) => total + amount,
        0,
      ),
    );
    const budgetPaise = project.budget;
    const remainingBudgetPaise = budgetPaise - actualExpensesPaise;
    const outstandingInvoicesPaise = pending.get(id) ?? 0;
    const utilizationPercentage = budgetPaise
      ? Number(((actualExpensesPaise / budgetPaise) * 100).toFixed(1))
      : null;
    return {
      id,
      projectName: project.name,
      organizationId: project.organizationId,
      budgetPaise,
      actualExpensesPaise,
      materialExpensesPaise,
      contractorExpensesPaise,
      otherExpensesPaise:
        actualExpensesPaise - materialExpensesPaise - contractorExpensesPaise,
      outstandingInvoicesPaise,
      remainingBudgetPaise,
      utilizationPercentage,
      projectedCommittedCostPaise: safeMoney(
        actualExpensesPaise + outstandingInvoicesPaise,
      ),
      overBudgetPaise: Math.max(0, -remainingBudgetPaise),
      overBudget: remainingBudgetPaise < 0,
      categories: expenseCategories.map((category) => ({
        category,
        amountPaise: breakdown?.get(category) ?? 0,
      })),
    };
  });
}

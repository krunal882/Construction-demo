import { Types } from "mongoose";
import { Contractor } from "../models/contractor.model";
import { ContractorAssignment } from "../models/contractor-assignment.model";
import { ContractorInvoice } from "../models/contractor-invoice.model";
import { MaterialRequest } from "../models/material-request.model";
import { Milestone } from "../models/milestone.model";
import { Task, taskStatuses, type TaskStatus } from "../models/task.model";
import { UserRole } from "../types/auth";
import { todayUtc } from "../utils/project-validation";
import {
  financialSummaries,
  invoiceOutstanding,
  moneySum,
  reportProjects,
  reportScope,
  safeMoney,
} from "./financial-summary.service";
import {
  canViewBudget,
  contractorTaskScope,
  type ProjectActor,
} from "./project-access.service";

export async function dashboard(
  actor: ProjectActor,
  filters: { projectId?: string; organizationId?: string },
) {
  const projects = await reportProjects(actor, filters);
  const scope = reportScope(projects);
  const taskScope = { ...scope, ...contractorTaskScope(actor) };
  const contractor = actor.role === UserRole.CONTRACTOR;

  const [
    taskGroups,
    deadlines,
    delayedMilestones,
    pendingMaterialRequests,
    contractors,
    financials,
    ownWork,
  ] = await Promise.all([
    Task.aggregate<{
      _id: { projectId: Types.ObjectId; status: TaskStatus };
      count: number;
    }>([
      { $match: taskScope },
      {
        $group: {
          _id: { projectId: "$projectId", status: "$status" },
          count: { $sum: 1 },
        },
      },
    ]),
    Task.find({
      ...taskScope,
      status: { $ne: "done" },
      dueDate: { $gte: todayUtc() },
    })
      .select("title projectId dueDate status")
      .sort({ dueDate: 1, _id: 1 })
      .limit(8)
      .lean(),
    contractor
      ? undefined
      : Milestone.countDocuments({
          ...scope,
          status: { $ne: "completed" },
          dueDate: { $lt: todayUtc() },
        }),
    contractor
      ? undefined
      : MaterialRequest.countDocuments({
          ...scope,
          status: "pending_approval",
        }),
    contractor ? undefined : contractorCount(actor, projects, filters),
    canViewBudget(actor) ? financialSummaries(projects) : undefined,
    contractor ? contractorMetrics(actor, filters.projectId) : undefined,
  ]);
  const statusTotals = new Map<TaskStatus, number>();
  const projectTotals = new Map<string, { total: number; done: number }>();
  for (const row of taskGroups) {
    const { projectId, status } = row._id;
    statusTotals.set(status, (statusTotals.get(status) ?? 0) + row.count);
    const totals = projectTotals.get(String(projectId)) ?? {
      total: 0,
      done: 0,
    };
    totals.total += row.count;
    if (status === "done") totals.done += row.count;
    projectTotals.set(String(projectId), totals);
  }
  const totalTasks = [...statusTotals.values()].reduce(
    (total, count) => total + count,
    0,
  );
  const done = statusTotals.get("done") ?? 0;
  const names = new Map(
    projects.map((project) => [String(project._id), project.name]),
  );
  const projectProgress = projects.map((project) => {
    const totals = projectTotals.get(String(project._id));
    return {
      id: project._id,
      name: project.name,
      progress: totals?.total
        ? Math.round((totals.done / totals.total) * 100)
        : 0,
    };
  });

  const money = financials && {
    budgetPaise: safeMoney(
      financials.reduce((sum, item) => sum + item.budgetPaise, 0),
    ),
    actualExpensesPaise: safeMoney(
      financials.reduce((sum, item) => sum + item.actualExpensesPaise, 0),
    ),
    outstandingInvoicesPaise: safeMoney(
      financials.reduce((sum, item) => sum + item.outstandingInvoicesPaise, 0),
    ),
    materialExpensesPaise: safeMoney(
      financials.reduce((sum, item) => sum + item.materialExpensesPaise, 0),
    ),
    contractorExpensesPaise: safeMoney(
      financials.reduce((sum, item) => sum + item.contractorExpensesPaise, 0),
    ),
    otherExpensesPaise: safeMoney(
      financials.reduce((sum, item) => sum + item.otherExpensesPaise, 0),
    ),
    projects: financials,
  };

  return {
    metrics: {
      totalProjects: projects.length,
      activeSites: projects.filter(
        (project) => project.status === "in_progress",
      ).length,
      totalTasks,
      pendingTasks: totalTasks - done,
      overallProgress: totalTasks ? Math.round((done / totalTasks) * 100) : 0,
      contractors,
      delayedMilestones,
      pendingMaterialRequests,
    },
    taskStatus: taskStatuses.map((status) => ({
      status,
      count: statusTotals.get(status) ?? 0,
    })),
    projectProgress,
    deadlines: deadlines.map((task) => ({
      id: task._id,
      projectId: task.projectId,
      projectName: names.get(String(task.projectId)),
      title: task.title,
      dueDate: task.dueDate,
      status: task.status,
    })),
    financials: money,
    contractor: ownWork,
  };
}

async function contractorCount(
  actor: ProjectActor,
  projects: Awaited<ReturnType<typeof reportProjects>>,
  filters: { projectId?: string; organizationId?: string },
) {
  if (
    !filters.projectId &&
    (actor.role === UserRole.SUPER_ADMIN ||
      actor.role === UserRole.ORGANIZATION_ADMIN)
  ) {
    return Contractor.countDocuments({
      ...(filters.organizationId
        ? { organizationId: filters.organizationId }
        : actor.organizationId
          ? { organizationId: actor.organizationId }
          : {}),
    });
  }
  const scope = reportScope(projects);
  const ids = await ContractorAssignment.distinct("contractorId", scope);
  return Contractor.countDocuments({
    organizationId: scope.organizationId,
    $or: [
      { _id: { $in: ids } },
      { userId: { $in: projects.flatMap((project) => project.teamMembers) } },
    ],
  });
}

async function contractorMetrics(actor: ProjectActor, projectId?: string) {
  const profile = await Contractor.findOne({
    organizationId: actor.organizationId,
    userId: actor._id,
  }).select("_id");
  const owner = {
    organizationId: actor.organizationId,
    contractorId: profile?._id ?? null,
    ...(projectId ? { projectId: new Types.ObjectId(projectId) } : {}),
  };
  const [assignments, invoices] = await Promise.all([
    ContractorAssignment.aggregate<{
      _id: null;
      count: number;
      progress: number;
      agreed: Types.Decimal128;
    }>([
      { $match: owner },
      {
        $group: {
          _id: null,
          count: { $sum: 1 },
          progress: { $avg: "$progress" },
          agreed: moneySum("$agreedAmountPaise"),
        },
      },
    ]),
    ContractorInvoice.aggregate<{
      _id: string;
      count: number;
      approved: Types.Decimal128;
      paid: Types.Decimal128;
      outstanding: Types.Decimal128;
    }>([
      { $match: owner },
      {
        $group: {
          _id: "$status",
          count: { $sum: 1 },
          approved: moneySum({
            $cond: [{ $eq: ["$status", "approved"] }, "$amountPaise", 0],
          }),
          paid: moneySum({ $ifNull: ["$paidAmountPaise", 0] }),
          outstanding: moneySum({
            $cond: [{ $eq: ["$status", "approved"] }, invoiceOutstanding, 0],
          }),
        },
      },
    ]),
  ]);
  return {
    assignments: assignments[0]?.count ?? 0,
    reportedProgress: Math.round(assignments[0]?.progress ?? 0),
    agreedAmountPaise: safeMoney(assignments[0]?.agreed ?? 0),
    invoices: invoices.map((row) => ({ status: row._id, count: row.count })),
    approvedAmountPaise: safeMoney(
      invoices.find((row) => row._id === "approved")?.approved ?? 0,
    ),
    paidAmountPaise: safeMoney(
      invoices.find((row) => row._id === "approved")?.paid ?? 0,
    ),
    outstandingAmountPaise: safeMoney(
      invoices.find((row) => row._id === "approved")?.outstanding ?? 0,
    ),
  };
}

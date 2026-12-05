import type { RequestHandler } from "express";
import { HttpError } from "../middleware/error.middleware";
import { Approval } from "../models/approval.model";
import { Contractor } from "../models/contractor.model";
import { ContractorAssignment } from "../models/contractor-assignment.model";
import { ContractorInvoice } from "../models/contractor-invoice.model";
import { Material } from "../models/material.model";
import { MaterialRequest } from "../models/material-request.model";
import { Milestone } from "../models/milestone.model";
import { Phase } from "../models/phase.model";
import { Project } from "../models/project.model";
import { User } from "../models/user.model";
import { decideApproval } from "../services/approval.service";
import { remainingReservation } from "../services/inventory.service";
import { operationProjectScope } from "../services/operations-access.service";
import {
  actorOf,
  projectManagers,
  type ProjectActor,
} from "../services/project-access.service";
import { UserRole } from "../types/auth";
import {
  approvalList,
  approveInput,
  rejectInput,
  timeRange,
} from "../utils/operations-validation";
import { idParams, noQuery } from "../utils/project-validation";
import { pageInfo, searchPattern } from "../utils/validation";

type ApprovalDoc = InstanceType<typeof Approval>;

function engineerScope(actor: ProjectActor) {
  return actor.role === UserRole.SITE_ENGINEER
    ? { requestedBy: actor._id, type: { $ne: "contractor_invoice" as const } }
    : {};
}

function sameScope(
  row: ApprovalDoc,
  resource: {
    organizationId: { equals(id: unknown): boolean };
    projectId: { equals(id: unknown): boolean };
  },
) {
  return (
    resource.organizationId.equals(row.organizationId) &&
    resource.projectId.equals(row.projectId)
  );
}

async function presentApprovals(actor: ProjectActor, approvals: ApprovalDoc[]) {
  if (!approvals.length) return [];
  const organizationId = { $in: approvals.map((item) => item.organizationId) };
  const ids = (type: ApprovalDoc["type"]) =>
    approvals
      .filter((item) => item.type === type)
      .map((item) => item.resourceId);
  const [people, projects, requests, invoices, milestones] = await Promise.all([
    User.find({
      organizationId,
      _id: {
        $in: approvals.flatMap((item) => [
          item.requestedBy,
          ...(item.reviewedBy ? [item.reviewedBy] : []),
          ...item.history.map((history) => history.actorId),
        ]),
      },
    })
      .select("name")
      .lean(),
    Project.find({
      organizationId,
      _id: { $in: approvals.map((item) => item.projectId) },
    })
      .select("name")
      .lean(),
    MaterialRequest.find({
      organizationId,
      _id: { $in: ids("material_request") },
    })
      .select("materialId organizationId projectId")
      .lean(),
    ContractorInvoice.find({
      organizationId,
      _id: { $in: ids("contractor_invoice") },
    })
      .select("invoiceNumber organizationId projectId")
      .lean(),
    Milestone.find({ organizationId, _id: { $in: ids("milestone") } })
      .select("title organizationId projectId")
      .lean(),
  ]);
  const materials = await Material.find({
    organizationId,
    _id: { $in: requests.map((item) => item.materialId) },
  })
    .select("name")
    .lean();
  const personNames = new Map(
    people.map((item) => [String(item._id), item.name]),
  );
  const projectNames = new Map(
    projects.map((item) => [String(item._id), item.name]),
  );
  const names = new Map(materials.map((item) => [String(item._id), item.name]));
  const titles = new Map<
    string,
    Pick<ApprovalDoc, "organizationId" | "projectId"> & { title?: string }
  >([
    ...requests.map(
      (item) =>
        [
          String(item._id),
          { ...item, title: names.get(String(item.materialId)) },
        ] as const,
    ),
    ...invoices.map(
      (item) =>
        [String(item._id), { ...item, title: item.invoiceNumber }] as const,
    ),
    ...milestones.map((item) => [String(item._id), item] as const),
  ]);
  return approvals.map((item) => {
    const resource = titles.get(String(item.resourceId));
    return {
      id: item.id as string,
      organizationId: item.organizationId,
      projectId: item.projectId,
      type: item.type,
      resourceId: item.resourceId,
      resourceTitle:
        resource && sameScope(item, resource)
          ? resource.title
          : "Unavailable resource",
      projectName: projectNames.get(String(item.projectId)),
      requestedBy: item.requestedBy,
      requesterName: personNames.get(String(item.requestedBy)),
      requestedAt: item.requestedAt,
      status: item.status,
      reviewedBy: item.reviewedBy,
      reviewerName: personNames.get(String(item.reviewedBy)),
      reviewedAt: item.reviewedAt,
      reviewerComment: item.reviewerComment,
      canDecide:
        item.status === "pending" &&
        projectManagers.includes(actor.role) &&
        !item.requestedBy.equals(actor._id),
      history: item.history.map((entry) => ({
        action: entry.action,
        actorId: entry.actorId,
        actorName: personNames.get(String(entry.actorId)),
        comment: entry.comment,
        previousStatus: entry.previousStatus,
        newStatus: entry.newStatus,
        timestamp: entry.timestamp,
      })),
    };
  });
}

async function approvalDetails(approval: ApprovalDoc) {
  const scope = {
    organizationId: approval.organizationId,
    projectId: approval.projectId,
    _id: approval.resourceId,
  };
  if (approval.type === "material_request") {
    const request = await MaterialRequest.findOne(scope);
    if (!request) return null;
    const material = await Material.findOne({
      _id: request.materialId,
      organizationId: request.organizationId,
    }).select("name sku unit");
    return {
      materialName: material?.name,
      sku: material?.sku,
      unit: material?.unit,
      quantity: request.quantity,
      purpose: request.purpose,
      consumedQuantity: request.consumedQuantity,
      releasedQuantity: request.releasedQuantity,
      remainingQuantity: remainingReservation(request),
      requiredDate: request.requiredDate,
      status: request.status,
    };
  }
  if (approval.type === "contractor_invoice") {
    const invoice = await ContractorInvoice.findOne(scope);
    if (!invoice) return null;
    const assignment = await ContractorAssignment.findOne({
      _id: invoice.assignmentId,
      organizationId: scope.organizationId,
      projectId: scope.projectId,
      contractorId: invoice.contractorId,
    });
    const contractor = await Contractor.findOne({
      _id: invoice.contractorId,
      organizationId: scope.organizationId,
    }).select("companyName");
    const [commitment] = assignment
      ? await ContractorInvoice.aggregate<{ total: number }>([
          {
            $match: {
              organizationId: scope.organizationId,
              projectId: scope.projectId,
              assignmentId: assignment._id,
              contractorId: invoice.contractorId,
              status: { $in: ["pending_approval", "approved"] },
            },
          },
          { $group: { _id: null, total: { $sum: "$amountPaise" } } },
        ])
      : [];
    return {
      companyName: contractor?.companyName,
      assignmentTitle: assignment?.title,
      invoiceNumber: invoice.invoiceNumber,
      amountPaise: invoice.amountPaise,
      agreedAmountPaise: assignment?.agreedAmountPaise,
      committedPaise: commitment?.total ?? 0,
      description: invoice.description,
      status: invoice.status,
    };
  }
  const milestone = await Milestone.findOne(scope);
  if (!milestone) return null;
  const phase = await Phase.findOne({
    _id: milestone.phaseId,
    organizationId: scope.organizationId,
    projectId: scope.projectId,
  }).select("name");
  return {
    title: milestone.title,
    phaseName: phase?.name,
    dueDate: milestone.dueDate,
    description: milestone.description,
    status: milestone.status,
    submittedAt: milestone.submittedAt,
  };
}

export const listApprovals: RequestHandler = async (req, res) => {
  const input = approvalList.parse(req.query);
  const actor = actorOf(req);
  const project = await operationProjectScope(
    actor,
    input.projectId,
    input.organizationId,
  );
  const requestedAt = timeRange(input.from, input.to);
  const filter = {
    ...project,
    ...engineerScope(actor),
    ...(input.status && { status: input.status }),
    ...(input.resourceId && { resourceId: input.resourceId }),
    ...(input.search && { reviewerComment: searchPattern(input.search) }),
    ...(requestedAt && { requestedAt }),
    $and: [
      ...(input.type ? [{ type: input.type }] : []),
      ...(input.requestedBy ? [{ requestedBy: input.requestedBy }] : []),
      ...(input.history ? [{ status: { $ne: "pending" as const } }] : []),
    ],
  };
  const { $and, ...base } = filter;
  const query = $and.length ? filter : base;
  const [items, total] = await Promise.all([
    Approval.find(query)
      .sort({ [input.sort]: input.order, _id: 1 })
      .skip((input.page - 1) * input.limit)
      .limit(input.limit),
    Approval.countDocuments(query),
  ]);
  res.json({
    success: true,
    data: await presentApprovals(actor, items),
    pagination: pageInfo(input.page, input.limit, total),
  });
};

export const getApproval: RequestHandler = async (req, res) => {
  const { id } = idParams.parse(req.params);
  noQuery.parse(req.query);
  const actor = actorOf(req);
  const approval = await Approval.findOne({
    _id: id,
    ...(await operationProjectScope(actor)),
    ...engineerScope(actor),
  });
  if (!approval) throw new HttpError(404, "Approval not found");
  const [summary, resource] = await Promise.all([
    presentApprovals(actor, [approval]),
    approvalDetails(approval),
  ]);
  res.json({ success: true, data: { ...summary[0], resource } });
};

export function decisionHandler(
  decision: "approved" | "rejected",
): RequestHandler {
  return async (req, res) => {
    const { id } = idParams.parse(req.params);
    noQuery.parse(req.query);
    const actor = actorOf(req);
    const { comment } = (
      decision === "approved" ? approveInput : rejectInput
    ).parse(req.body ?? {});
    const approval = await decideApproval(actor, id, decision, comment);
    const [data] = await presentApprovals(actor, [approval]);
    res.json({ success: true, data });
  };
}

import { invoicePayment } from "../services/payment.service";
import { recordActivity } from "../services/activity.service";
import { publishChange } from "../services/realtime.service";
import type { RequestHandler } from "express";
import { HttpError } from "../middleware/error.middleware";
import { Approval } from "../models/approval.model";
import { Contractor } from "../models/contractor.model";
import { ContractorAssignment } from "../models/contractor-assignment.model";
import { ContractorInvoice } from "../models/contractor-invoice.model";
import { ContractorProgress } from "../models/contractor-progress.model";
import { Project } from "../models/project.model";
import { User } from "../models/user.model";
import {
  createContractor,
  createContractorAssignment,
  submitContractorInvoice,
  submitProgress,
  updateContractorAssignment,
} from "../services/contractor.service";
import {
  hasContractFinancialAccess,
  operationProjectScope,
  organizationScope,
  ownContractor,
} from "../services/operations-access.service";
import {
  actorOf,
  projectScope,
  requireProject,
  tenantId,
  type ProjectActor,
} from "../services/project-access.service";
import { UserRole } from "../types/auth";
import {
  accountOptions,
  activeUpdate,
  assignmentCreate,
  assignmentList,
  assignmentUpdate,
  contractorCreate,
  contractorList,
  contractorUpdate,
  invoiceCreate,
  invoiceList,
  progressCreate,
  progressList,
  timeRange,
} from "../utils/operations-validation";
import { idParams, noQuery } from "../utils/project-validation";
import { pageInfo, searchPattern } from "../utils/validation";

type ProfileDoc = InstanceType<typeof Contractor>;
type AssignmentDoc = InstanceType<typeof ContractorAssignment>;
type InvoiceDoc = InstanceType<typeof ContractorInvoice>;

async function profileScope(
  actor: ProjectActor,
  projectId?: string,
  organizationId?: string,
) {
  const tenant = organizationScope(actor, organizationId);
  if (actor.role === UserRole.CONTRACTOR && !projectId)
    return { ...tenant, userId: actor._id };
  if (
    !projectId &&
    [UserRole.SUPER_ADMIN, UserRole.ORGANIZATION_ADMIN].includes(actor.role)
  )
    return tenant;
  const selected = projectId ? await requireProject(actor, projectId) : null;
  if (
    selected &&
    organizationId &&
    !selected.organizationId.equals(organizationId)
  )
    throw new HttpError(404, "Project not found");
  const projects = selected
    ? [selected]
    : await Project.find(projectScope(actor)).select("teamMembers");
  const assignments = await ContractorAssignment.distinct("contractorId", {
    ...tenant,
    ...(selected && { organizationId: selected.organizationId }),
    projectId: { $in: projects.map((project) => project._id) },
  });
  return {
    ...tenant,
    ...(selected && { organizationId: selected.organizationId }),
    ...(actor.role === UserRole.CONTRACTOR && { userId: actor._id }),
    $or: [
      { userId: { $in: projects.flatMap((project) => project.teamMembers) } },
      { _id: { $in: assignments.map(String) } },
    ],
  };
}

async function presentProfiles(actor: ProjectActor, profiles: ProfileDoc[]) {
  if (!profiles.length) return [];
  const orgIds = profiles.map(({ organizationId }) => organizationId);
  const projects = await Project.find({
    ...projectScope(actor),
    organizationId: { $in: orgIds },
    teamMembers: {
      $in: profiles.map(({ userId }) => userId),
      ...(actor.role === UserRole.PROJECT_MANAGER ||
      actor.role === UserRole.SITE_ENGINEER
        ? { $all: [actor._id] }
        : {}),
    },
  })
    .select("name teamMembers organizationId")
    .lean();
  return profiles.map((profile) => ({
    id: profile.id as string,
    organizationId: profile.organizationId,
    userId: profile.userId,
    companyName: profile.companyName,
    specialization: profile.specialization,
    isActive: profile.isActive,
    description: profile.description,
    createdAt: profile.createdAt,
    ...(actor.role !== UserRole.SITE_ENGINEER && {
      contactPerson: profile.contactPerson,
      email: profile.email,
      phone: profile.phone,
      address: profile.address,
    }),
    projects: projects
      .filter(
        (project) =>
          project.organizationId.equals(profile.organizationId) &&
          project.teamMembers.some((id) => id.equals(profile.userId)),
      )
      .map((project) => ({ id: String(project._id), name: project.name })),
  }));
}

async function contractorWorkScope(
  actor: ProjectActor,
  projectId?: string,
  organizationId?: string,
) {
  if (actor.role === UserRole.CONTRACTOR) {
    const tenant = organizationScope(actor, organizationId);
    const contractor = await ownContractor(actor);
    return {
      ...tenant,
      contractorId: contractor._id,
      ...(projectId && { projectId }),
    };
  }
  return operationProjectScope(actor, projectId, organizationId);
}

async function presentAssignments(
  actor: ProjectActor,
  records: AssignmentDoc[],
) {
  if (!records.length) return [];
  const organizationId = { $in: records.map((item) => item.organizationId) };
  const [projects, contractors] = await Promise.all([
    Project.find({
      organizationId,
      _id: { $in: records.map((item) => item.projectId) },
    })
      .select("name")
      .lean(),
    Contractor.find({
      organizationId,
      _id: { $in: records.map((item) => item.contractorId) },
    })
      .select("companyName isActive")
      .lean(),
  ]);
  const projectNames = new Map(
    projects.map((item) => [String(item._id), item.name]),
  );
  const companies = new Map(
    contractors.map((item) => [String(item._id), item]),
  );
  return records.map((item) => ({
    id: item.id as string,
    contractorId: item.contractorId,
    companyName: companies.get(String(item.contractorId))?.companyName,
    contractorActive: companies.get(String(item.contractorId))?.isActive,
    projectId: item.projectId,
    projectName: projectNames.get(String(item.projectId)),
    organizationId: item.organizationId,
    phaseId: item.phaseId,
    title: item.title,
    description: item.description,
    startDate: item.startDate,
    expectedCompletionDate: item.expectedCompletionDate,
    progress: item.progress,
    status: item.status,
    createdAt: item.createdAt,
    ...(hasContractFinancialAccess(actor) && {
      agreedAmountPaise: item.agreedAmountPaise,
    }),
  }));
}

async function presentInvoices(records: InvoiceDoc[]) {
  if (!records.length) return [];
  const organizationId = { $in: records.map((item) => item.organizationId) };
  const [companies, projects, assignments, reviews] = await Promise.all([
    Contractor.find({
      organizationId,
      _id: { $in: records.map((item) => item.contractorId) },
    })
      .select("companyName")
      .lean(),
    Project.find({
      organizationId,
      _id: { $in: records.map((item) => item.projectId) },
    })
      .select("name")
      .lean(),
    ContractorAssignment.find({
      organizationId,
      _id: { $in: records.map((item) => item.assignmentId) },
    })
      .select("title")
      .lean(),
    Approval.find({
      organizationId,
      type: "contractor_invoice",
      resourceId: { $in: records.map((item) => item._id) },
    })
      .select("resourceId reviewerComment reviewedAt")
      .lean(),
  ]);
  const names = (
    items: { _id: unknown }[],
    field: "companyName" | "name" | "title",
  ) =>
    new Map(
      items.map((item) => [
        String(item._id),
        (item as Partial<Record<typeof field, string>>)[field],
      ]),
    );
  const companyNames = names(companies, "companyName");
  const projectNames = names(projects, "name");
  const assignmentTitles = names(assignments, "title");
  const feedback = new Map(
    reviews.map((item) => [String(item.resourceId), item]),
  );
  return records.map((item) => ({
    id: item.id,
    organizationId: item.organizationId,
    contractorId: item.contractorId,
    projectId: item.projectId,
    assignmentId: item.assignmentId,
    companyName: companyNames.get(String(item.contractorId)),
    projectName: projectNames.get(String(item.projectId)),
    assignmentTitle: assignmentTitles.get(String(item.assignmentId)),
    invoiceNumber: item.invoiceNumber,
    description: item.description,
    amountPaise: item.amountPaise,
    status: item.status,
    submittedAt: item.submittedAt,
    approvedAt: item.approvedAt,
    rejectedAt: item.rejectedAt,
    paidAt: item.paidAt,
    ...invoicePayment(item),
    reviewerComment: feedback.get(item.id)?.reviewerComment,
    reviewedAt: feedback.get(item.id)?.reviewedAt,
  }));
}

export const listContractors: RequestHandler = async (req, res) => {
  const actor = actorOf(req);
  const input = contractorList.parse(req.query);
  const scope = await profileScope(
    actor,
    input.projectId,
    input.organizationId,
  );
  const pattern = searchPattern(input.search);
  const filter = {
    ...scope,
    ...(input.status && { isActive: input.status === "active" }),
    ...(input.specialization && {
      specialization: searchPattern(input.specialization),
    }),
    ...(input.search && {
      $and: [
        {
          $or: [
            { companyName: pattern },
            ...(actor.role === UserRole.SITE_ENGINEER
              ? []
              : [{ contactPerson: pattern }]),
          ],
        },
      ],
    }),
  };
  const [records, total] = await Promise.all([
    Contractor.find(filter)
      .sort({ [input.sort]: input.order, _id: 1 })
      .skip((input.page - 1) * input.limit)
      .limit(input.limit),
    Contractor.countDocuments(filter),
  ]);
  res.json({
    success: true,
    data: await presentProfiles(actor, records),
    pagination: pageInfo(input.page, input.limit, total),
  });
};

export const listContractorAccounts: RequestHandler = async (req, res) => {
  const actor = actorOf(req);
  const { page, limit, search } = accountOptions.parse(req.query);
  const organizationId = tenantId(actor);
  const linked = await Contractor.distinct("userId", { organizationId });
  const pattern = searchPattern(search);
  const filter = {
    organizationId,
    role: UserRole.CONTRACTOR,
    isActive: true,
    _id: { $nin: linked.map(String) },
    ...(search && { $or: [{ name: pattern }, { email: pattern }] }),
  };
  const [records, total] = await Promise.all([
    User.find(filter)
      .select("name email")
      .sort({ name: 1, _id: 1 })
      .skip((page - 1) * limit)
      .limit(limit),
    User.countDocuments(filter),
  ]);
  res.json({
    success: true,
    data: records.map((user) => ({
      id: user.id,
      name: user.name,
      email: user.email,
    })),
    pagination: pageInfo(page, limit, total),
  });
};

export const getContractor: RequestHandler = async (req, res) => {
  const { id } = idParams.parse(req.params);
  noQuery.parse(req.query);
  const actor = actorOf(req);
  const record = await Contractor.findOne({
    _id: id,
    ...(await profileScope(actor)),
  });
  if (!record) throw new HttpError(404, "Contractor not found");
  const [data] = await presentProfiles(actor, [record]);
  res.json({ success: true, data });
};

export const addContractor: RequestHandler = async (req, res) => {
  noQuery.parse(req.query);
  const actor = actorOf(req);
  const record = await createContractor(
    actor,
    contractorCreate.parse(req.body),
  );
  await recordActivity(actor, "contractor.created", record);
  publishChange("operations", record);
  const [data] = await presentProfiles(actor, [record]);
  res.status(201).json({ success: true, data });
};

export const editContractor: RequestHandler = async (req, res) => {
  const { id } = idParams.parse(req.params);
  noQuery.parse(req.query);
  const actor = actorOf(req);
  const fields = contractorUpdate.parse(req.body);
  const record = await Contractor.findOneAndUpdate(
    { _id: id, organizationId: tenantId(actor) },
    { $set: fields },
    { returnDocument: "after", runValidators: true },
  );
  if (!record) throw new HttpError(404, "Contractor not found");
  const [data] = await presentProfiles(actor, [record]);
  res.json({ success: true, data });
};

export const setContractorStatus: RequestHandler = async (req, res) => {
  const { id } = idParams.parse(req.params);
  noQuery.parse(req.query);
  const actor = actorOf(req);
  const { isActive } = activeUpdate.parse(req.body);
  const record = await Contractor.findOneAndUpdate(
    { _id: id, organizationId: tenantId(actor) },
    { $set: { isActive } },
    { returnDocument: "after" },
  );
  if (!record) throw new HttpError(404, "Contractor not found");
  await recordActivity(
    actor,
    isActive ? "contractor.activated" : "contractor.deactivated",
    record,
  );
  publishChange("operations", record);
  const [data] = await presentProfiles(actor, [record]);
  res.json({ success: true, data });
};

export const listAssignments: RequestHandler = async (req, res) => {
  const actor = actorOf(req);
  const input = assignmentList.parse(req.query);
  const scope = await contractorWorkScope(
    actor,
    input.projectId,
    input.organizationId,
  );
  const filter = {
    ...scope,
    ...(input.contractorId && { $and: [{ contractorId: input.contractorId }] }),
    ...(input.status && { status: input.status }),
    ...(input.search && { title: searchPattern(input.search) }),
  };
  const [items, total] = await Promise.all([
    ContractorAssignment.find(filter)
      .sort({ [input.sort]: input.order, _id: 1 })
      .skip((input.page - 1) * input.limit)
      .limit(input.limit),
    ContractorAssignment.countDocuments(filter),
  ]);
  res.json({
    success: true,
    data: await presentAssignments(actor, items),
    pagination: pageInfo(input.page, input.limit, total),
  });
};

export const getAssignment: RequestHandler = async (req, res) => {
  const { id } = idParams.parse(req.params);
  noQuery.parse(req.query);
  const actor = actorOf(req);
  const assignment = await ContractorAssignment.findOne({
    _id: id,
    ...(await contractorWorkScope(actor)),
  });
  if (!assignment) throw new HttpError(404, "Contractor assignment not found");
  const [data] = await presentAssignments(actor, [assignment]);
  res.json({ success: true, data });
};

export const addAssignment: RequestHandler = async (req, res) => {
  noQuery.parse(req.query);
  const actor = actorOf(req);
  const assignment = await createContractorAssignment(
    actor,
    assignmentCreate.parse(req.body),
  );
  publishChange("operations", assignment);
  publishChange("activity", {
    organizationId: assignment.organizationId,
    projectId: assignment.projectId,
    resourceType: "contractor_assignment",
  });
  const [data] = await presentAssignments(actor, [assignment]);
  res.status(201).json({ success: true, data });
};

export const editAssignment: RequestHandler = async (req, res) => {
  const { id } = idParams.parse(req.params);
  noQuery.parse(req.query);
  const actor = actorOf(req);
  const assignment = await updateContractorAssignment(
    actor,
    id,
    assignmentUpdate.parse(req.body),
  );
  publishChange("operations", assignment);
  publishChange("activity", {
    organizationId: assignment.organizationId,
    projectId: assignment.projectId,
    resourceType: "contractor_assignment",
  });
  const [data] = await presentAssignments(actor, [assignment]);
  res.json({ success: true, data });
};

export const listProgress: RequestHandler = async (req, res) => {
  const { id } = idParams.parse(req.params);
  const { page, limit } = progressList.parse(req.query);
  const actor = actorOf(req);
  const assignment = await ContractorAssignment.findOne({
    _id: id,
    ...(await contractorWorkScope(actor)),
  }).select("organizationId projectId contractorId");
  if (!assignment) throw new HttpError(404, "Contractor assignment not found");
  const filter = {
    organizationId: assignment.organizationId,
    projectId: assignment.projectId,
    contractorId: assignment.contractorId,
    assignmentId: assignment._id,
  };
  const [items, total] = await Promise.all([
    ContractorProgress.find(filter)
      .sort({ submittedAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    ContractorProgress.countDocuments(filter),
  ]);
  res.json({
    success: true,
    data: items.map((item) => ({
      id: item.id,
      progress: item.progress,
      description: item.description,
      submittedAt: item.submittedAt,
      submittedBy: item.submittedBy,
    })),
    pagination: pageInfo(page, limit, total),
  });
};

export const addProgress: RequestHandler = async (req, res) => {
  const { id } = idParams.parse(req.params);
  noQuery.parse(req.query);
  const item = await submitProgress(
    actorOf(req),
    id,
    progressCreate.parse(req.body),
  );
  publishChange("operations", item);
  publishChange("activity", {
    organizationId: item.organizationId,
    projectId: item.projectId,
    resourceType: "contractor_progress",
  });
  res.status(201).json({
    success: true,
    data: {
      id: item.id,
      progress: item.progress,
      description: item.description,
      submittedAt: item.submittedAt,
      submittedBy: item.submittedBy,
    },
  });
};

export const listInvoices: RequestHandler = async (req, res) => {
  const actor = actorOf(req);
  const input = invoiceList.parse(req.query);
  const scope = await contractorWorkScope(
    actor,
    input.projectId,
    input.organizationId,
  );
  const submittedAt = timeRange(input.from, input.to);
  const filter = {
    ...scope,
    ...(input.contractorId && { $and: [{ contractorId: input.contractorId }] }),
    ...(input.assignmentId && { assignmentId: input.assignmentId }),
    ...(input.status && { status: input.status }),
    ...(input.search && { invoiceNumber: searchPattern(input.search) }),
    ...(submittedAt && { submittedAt }),
  };
  const [items, total] = await Promise.all([
    ContractorInvoice.find(filter)
      .sort({ [input.sort]: input.order, _id: 1 })
      .skip((input.page - 1) * input.limit)
      .limit(input.limit),
    ContractorInvoice.countDocuments(filter),
  ]);
  res.json({
    success: true,
    data: await presentInvoices(items),
    pagination: pageInfo(input.page, input.limit, total),
  });
};

export const getInvoice: RequestHandler = async (req, res) => {
  const { id } = idParams.parse(req.params);
  noQuery.parse(req.query);
  const invoice = await ContractorInvoice.findOne({
    _id: id,
    ...(await contractorWorkScope(actorOf(req))),
  });
  if (!invoice) throw new HttpError(404, "Invoice not found");
  const [data] = await presentInvoices([invoice]);
  res.json({ success: true, data });
};

export const addInvoice: RequestHandler = async (req, res) => {
  noQuery.parse(req.query);
  const invoice = await submitContractorInvoice(
    actorOf(req),
    invoiceCreate.parse(req.body),
  );
  const [data] = await presentInvoices([invoice]);
  res.status(201).json({ success: true, data });
};

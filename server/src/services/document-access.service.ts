import type { ClientSession, Types } from "mongoose";
import { HttpError } from "../middleware/error.middleware";
import { Contractor } from "../models/contractor.model";
import { ContractorInvoice } from "../models/contractor-invoice.model";
import { Project } from "../models/project.model";
import { Task } from "../models/task.model";
import { UserRole } from "../types/auth";
import {
  contractorTaskScope,
  projectManagers,
  projectScope,
  type ProjectActor,
  type WorkScope,
} from "./project-access.service";

export async function documentScope(actor: ProjectActor, projectId?: string) {
  const projects = await Project.find({
    ...projectScope(actor),
    ...(projectId ? { _id: projectId } : {}),
  })
    .select("_id organizationId")
    .lean();
  if (projectId && !projects.length)
    throw new HttpError(404, "Project not found");
  const tenant = actor.organizationId
    ? { organizationId: actor.organizationId }
    : {};
  const scope = {
    ...tenant,
    projectId: { $in: projects.map((project) => project._id) },
  };
  const contractor = actor.role === UserRole.CONTRACTOR;
  const profile = contractor
    ? await Contractor.findOne({ ...tenant, userId: actor._id }).select("_id")
    : null;
  const [tasks, invoices] = await Promise.all([
    Task.find({ ...scope, ...contractorTaskScope(actor) })
      .select("_id")
      .lean(),
    actor.role === UserRole.SITE_ENGINEER || (contractor && !profile)
      ? []
      : ContractorInvoice.find({
          ...scope,
          ...(profile ? { contractorId: profile._id } : {}),
        })
          .select("_id status paidAt")
          .lean(),
  ]);
  return {
    filter: {
      ...scope,
      $or: [
        ...(contractor ? [] : [{ resourceType: { $exists: false } }]),
        {
          resourceType: "task" as const,
          resourceId: { $in: tasks.map((task) => task._id) },
        },
        {
          resourceType: "invoice" as const,
          resourceId: { $in: invoices.map((invoice) => invoice._id) },
        },
      ],
    },
    projects,
    protectedInvoices: new Set(
      invoices
        .filter((invoice) => invoice.status === "approved" || invoice.paidAt)
        .map((invoice) => String(invoice._id)),
    ),
  };
}

export function canDeleteDocument(
  actor: ProjectActor,
  document: {
    uploadedBy: Types.ObjectId;
    resourceType?: string | null;
    resourceId?: Types.ObjectId | null;
  },
  protectedInvoices: Set<string>,
) {
  return (
    actor.role !== UserRole.SUPER_ADMIN &&
    !(
      document.resourceType === "invoice" &&
      protectedInvoices.has(String(document.resourceId))
    ) &&
    (projectManagers.includes(actor.role) ||
      document.uploadedBy.equals(actor._id))
  );
}

export async function checkDocumentParent(
  actor: ProjectActor,
  scope: WorkScope,
  parent: {
    resourceType?: string | null;
    resourceId?: string | Types.ObjectId | null;
  },
  session: ClientSession,
) {
  if (parent.resourceType === "task") {
    if (
      !(await Task.exists({
        ...scope,
        _id: parent.resourceId,
        ...contractorTaskScope(actor),
      }).session(session))
    ) {
      throw new HttpError(404, "Task not found in this project");
    }
  } else if (parent.resourceType === "invoice") {
    if (actor.role === UserRole.SITE_ENGINEER)
      throw new HttpError(403, "Invoice documents are restricted");
    const profile =
      actor.role === UserRole.CONTRACTOR
        ? await Contractor.findOne({
            organizationId: scope.organizationId,
            userId: actor._id,
          }).session(session)
        : null;
    if (actor.role === UserRole.CONTRACTOR && !profile)
      throw new HttpError(404, "Contractor profile not found");
    const invoice = await ContractorInvoice.findOne({
      ...scope,
      _id: parent.resourceId,
      ...(profile ? { contractorId: profile._id } : {}),
    }).session(session);
    if (!invoice) throw new HttpError(404, "Invoice not found in this project");
    if (invoice.status === "approved" || invoice.paidAt)
      throw new HttpError(409, "Approved invoice attachments are locked");
  } else if (actor.role === UserRole.CONTRACTOR) {
    throw new HttpError(403, "Select an assigned task or your invoice");
  }
}

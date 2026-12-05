import { ContractorInvoice } from "../models/contractor-invoice.model";
import { Contractor } from "../models/contractor.model";
import type { RequestHandler } from "express";
import { z } from "zod";
import { ActivityLog } from "../models/activity-log.model";
import { Approval } from "../models/approval.model";
import { Notification } from "../models/notification.model";
import { Project } from "../models/project.model";
import { Task } from "../models/task.model";
import { HttpError } from "../middleware/error.middleware";
import { UserRole } from "../types/auth";
import { listQuery, objectId, pageInfo } from "../utils/validation";
import {
  actorOf,
  projectScope,
  contractorTaskScope,
} from "../services/project-access.service";
import { operationProjectScope } from "../services/operations-access.service";
import { publishChange } from "../services/realtime.service";

const paging = { page: listQuery.page, limit: listQuery.limit };
const noQuery = z.strictObject({});
const notificationList = z.strictObject({
  ...paging,
  unread: z.enum(["true", "false"]).optional(),
});
const activityList = z.strictObject({
  ...paging,
  projectId: objectId.optional(),
  organizationId: objectId.optional(),
  actorId: objectId.optional(),
  action: z
    .string()
    .regex(/^[a-z_.]+$/)
    .max(80)
    .optional(),
  resourceType: z
    .string()
    .regex(/^[a-z_]+$/)
    .max(50)
    .optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
});

function notificationOwner(req: Parameters<RequestHandler>[0]) {
  const actor = actorOf(req);
  return { userId: actor._id, organizationId: actor.organizationId ?? null };
}

export const listNotifications: RequestHandler = async (req, res) => {
  const { page, limit, unread } = notificationList.parse(req.query);
  const actor = actorOf(req);
  const filter = {
    ...notificationOwner(req),
    ...(unread === "true" ? { isRead: false } : {}),
  };
  const [rows, total] = await Promise.all([
    Notification.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Notification.countDocuments(filter),
  ]);
  const data = await Promise.all(
    rows.map(async (row) => {
      let href: string | undefined;
      if (
        row.projectId &&
        (await Project.exists({ _id: row.projectId, ...projectScope(actor) }))
      ) {
        if (row.resourceType === "project") href = "/projects/" + row.projectId;
        if (
          row.resourceType === "task" &&
          (await Task.exists({
            _id: row.resourceId,
            projectId: row.projectId,
            organizationId: row.organizationId,
            ...contractorTaskScope(actor),
          }))
        )
          href =
            "/projects/" +
            row.projectId +
            "?tab=tasks&taskId=" +
            row.resourceId;
        if (
          row.resourceType === "invoice" &&
          actor.role === UserRole.CONTRACTOR
        ) {
          const contractor = await Contractor.findOne({
            organizationId: row.organizationId,
            userId: actor._id,
          }).select("_id");
          if (
            contractor &&
            (await ContractorInvoice.exists({
              _id: row.resourceId,
              contractorId: contractor._id,
              projectId: row.projectId,
              organizationId: row.organizationId,
            }))
          ) {
            href =
              "/projects/" +
              row.projectId +
              "?tab=invoices&invoiceId=" +
              row.resourceId;
          }
        }
        if (row.resourceType === "approval") {
          const approval = await Approval.findOne({
            _id: row.resourceId,
            projectId: row.projectId,
            organizationId: row.organizationId,
            ...(actor.role === UserRole.SITE_ENGINEER
              ? { requestedBy: actor._id, type: { $ne: "contractor_invoice" } }
              : {}),
            ...(actor.role === UserRole.CONTRACTOR
              ? { requestedBy: actor._id, type: "contractor_invoice" }
              : {}),
          }).select("resourceId");
          if (approval)
            href =
              actor.role === UserRole.CONTRACTOR
                ? "/projects/" +
                  row.projectId +
                  "?tab=invoices&invoiceId=" +
                  approval.resourceId
                : "/approvals?approvalId=" + row.resourceId;
        }
      }
      return {
        id: row._id,
        type: row.type,
        title: row.title,
        message: row.message,
        isRead: row.isRead,
        createdAt: row.createdAt,
        readAt: row.readAt,
        href,
      };
    }),
  );
  res.json({ success: true, data, pagination: pageInfo(page, limit, total) });
};

export const unreadCount: RequestHandler = async (req, res) => {
  noQuery.parse(req.query);
  const count = await Notification.countDocuments({
    ...notificationOwner(req),
    isRead: false,
  });
  res.json({ success: true, data: { count } });
};

export const markRead: RequestHandler = async (req, res) => {
  const { id } = z.strictObject({ id: objectId }).parse(req.params);
  const owner = notificationOwner(req);
  const changed = await Notification.updateOne(
    { ...owner, _id: id, isRead: false },
    { $set: { isRead: true, readAt: new Date() } },
  );
  if (
    !changed.matchedCount &&
    !(await Notification.exists({ ...owner, _id: id }))
  )
    throw new HttpError(404, "Notification not found");
  if (changed.modifiedCount) publishChange("notification", owner);
  res.json({ success: true, data: null });
};

export const markAllRead: RequestHandler = async (req, res) => {
  const owner = notificationOwner(req);
  const changed = await Notification.updateMany(
    { ...owner, isRead: false },
    { $set: { isRead: true, readAt: new Date() } },
  );
  if (changed.modifiedCount) publishChange("notification", owner);
  res.json({ success: true, data: null });
};

export const listActivity: RequestHandler = async (req, res) => {
  const actor = actorOf(req);
  if (actor.role === UserRole.CONTRACTOR)
    throw new HttpError(403, "Activity logs are restricted");
  const { page, limit, projectId, organizationId, from, to, ...criteria } =
    activityList.parse(req.query);
  const scope = await operationProjectScope(actor, projectId, organizationId);
  const filter = {
    $and: [
      scope,
      criteria,
      {
        ...(actor.role === UserRole.SITE_ENGINEER
          ? {
              resourceType: {
                $in: [
                  "project",
                  "task",
                  "phase",
                  "milestone",
                  "material_request",
                ],
              },
            }
          : {}),
        ...(from || to
          ? {
              createdAt: {
                ...(from ? { $gte: new Date(from) } : {}),
                ...(to ? { $lte: new Date(to + "T23:59:59.999Z") } : {}),
              },
            }
          : {}),
      },
    ],
  };
  const [logs, total] = await Promise.all([
    ActivityLog.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    ActivityLog.countDocuments(filter),
  ]);
  const projects = await Project.find({
    ...projectScope(actor),
    _id: { $in: logs.flatMap((row) => (row.projectId ? [row.projectId] : [])) },
  })
    .select("name")
    .lean();
  const names = new Map(
    projects.map((project) => [String(project._id), project.name]),
  );
  res.json({
    success: true,
    pagination: pageInfo(page, limit, total),
    data: logs.map((row) => ({
      id: row._id,
      projectId: row.projectId,
      projectName: names.get(String(row.projectId)),
      actorId: row.actorId,
      actorName: row.actorName,
      actorRole: row.actorRole,
      action: row.action,
      resourceType: row.resourceType,
      resourceId: row.resourceId,
      description: row.description,
      createdAt: row.createdAt,
    })),
  });
};

import { createHash } from "node:crypto";
import { Types } from "mongoose";
import { ActivityLog } from "./models/activity-log.model";
import { Approval } from "./models/approval.model";
import { ContractorProgress } from "./models/contractor-progress.model";
import { MaterialRequest } from "./models/material-request.model";
import { Notification } from "./models/notification.model";
import { Project } from "./models/project.model";
import { Task } from "./models/task.model";
import { User } from "./models/user.model";

function demoId(...parts: string[]) {
  return new Types.ObjectId(
    createHash("sha256").update(parts.join(":")).digest("hex").slice(0, 24),
  );
}

export async function seedCollaboration(
  slug: string,
  organizationId: Types.ObjectId,
) {
  const admin = await User.findOne({
    organizationId,
    email: "admin." + slug + "@example.com",
  }).orFail();
  const engineer = await User.findOne({
    organizationId,
    email: "engineer." + slug + "@example.com",
  }).orFail();
  const task = await Task.findOne({ organizationId, assigneeIds: engineer._id })
    .sort({ _id: 1 })
    .orFail();
  const project = await Project.findOne({
    organizationId,
    _id: task.projectId,
  }).orFail();
  const [progress, request, decision] = await Promise.all([
    ContractorProgress.findOne({ organizationId }).sort({ _id: 1 }),
    MaterialRequest.findOne({ organizationId }).sort({ _id: 1 }),
    Approval.findOne({
      organizationId,
      status: "approved",
      reviewedBy: { $ne: null },
    }).sort({ _id: 1 }),
  ]);
  const entries = [
    {
      action: "project.created",
      resourceType: "project",
      resourceId: project._id,
      projectId: project._id,
      actorId: project.createdBy,
      createdAt: project.createdAt,
      description: "Project created",
    },
    {
      action: "task.assignment_changed",
      resourceType: "task",
      resourceId: task._id,
      projectId: task.projectId,
      actorId: task.createdBy,
      createdAt: task.createdAt,
      description: "Task assignee added",
    },
    ...(progress
      ? [
          {
            action: "contractor_progress.submitted",
            resourceType: "contractor_progress",
            resourceId: progress._id,
            projectId: progress.projectId,
            actorId: progress.submittedBy,
            createdAt: progress.submittedAt,
            description: "Contractor progress submitted",
          },
        ]
      : []),
    ...(request
      ? [
          {
            action: "material_request.reserved",
            resourceType: "material_request",
            resourceId: request._id,
            projectId: request.projectId,
            actorId: request.requestedBy,
            createdAt: request.createdAt,
            description: "Material reservation created",
          },
        ]
      : []),
    ...(decision?.reviewedBy && decision.reviewedAt
      ? [
          {
            action: decision.type + ".approved",
            resourceType: decision.type,
            resourceId: decision.resourceId,
            projectId: decision.projectId,
            actorId: decision.reviewedBy,
            createdAt: decision.reviewedAt,
            description: "Request approved",
          },
        ]
      : []),
  ];
  for (const entry of entries) {
    if (
      await ActivityLog.exists({
        organizationId,
        action: entry.action,
        resourceId: entry.resourceId,
      })
    )
      continue;
    const actor =
      (await User.findOne({ organizationId, _id: entry.actorId }).select(
        "name role",
      )) ?? admin;
    await ActivityLog.updateOne(
      {
        _id: demoId(slug, "activity", entry.action, String(entry.resourceId)),
        organizationId,
      },
      {
        $setOnInsert: {
          ...entry,
          actorName: actor.name,
          actorRole: actor.role,
        },
      },
      { upsert: true, timestamps: false },
    );
  }
  const notices = [
    {
      type: "task_assignment",
      title: "Task assigned",
      message: "A project task was assigned to you.",
      resourceType: "task",
      resourceId: task._id,
      createdAt: task.createdAt,
      isRead: false,
    },
    {
      type: "project_update",
      title: "Project assignment",
      message: "You were added to the project team.",
      resourceType: "project",
      resourceId: project._id,
      createdAt: project.createdAt,
      isRead: true,
      readAt: task.createdAt,
    },
  ];
  for (const notice of notices) {
    await Notification.updateOne(
      {
        organizationId,
        userId: engineer._id,
        deduplicationKey: "demo:" + notice.type,
      },
      { $setOnInsert: { ...notice, projectId: project._id } },
      { upsert: true, timestamps: false },
    );
  }
}

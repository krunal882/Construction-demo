import { recordActivity } from "./activity.service";
import { notifyApproval, publishNotifications } from "./notification.service";
import { publishChange } from "./realtime.service";
import mongoose, { type ClientSession, type Types } from "mongoose";
import { Approval, type ApprovalType } from "../models/approval.model";
import { Milestone } from "../models/milestone.model";
import { Project } from "../models/project.model";
import { HttpError } from "../middleware/error.middleware";
import {
  tenantId,
  withProjectWrite,
  workScope,
  type ProjectActor,
  type WorkScope,
} from "./project-access.service";

export function createApproval(
  scope: WorkScope,
  type: ApprovalType,
  resourceId: Types.ObjectId,
  requestedBy: Types.ObjectId,
  session: ClientSession,
  requestedAt = new Date(),
) {
  return new Approval({
    ...scope,
    type,
    resourceId,
    requestedBy,
    requestedAt,
    history: [
      {
        action: "submitted",
        actorId: requestedBy,
        previousStatus: null,
        newStatus: "pending",
        timestamp: requestedAt,
      },
    ],
  }).save({ session });
}

export async function submitMilestoneForApproval(
  actor: ProjectActor,
  id: string,
) {
  const current = await Milestone.findOne({
    _id: id,
    organizationId: tenantId(actor),
  }).select("projectId");
  if (!current) throw new HttpError(404, "Milestone not found");
  const { milestone, approval, notified } = await withProjectWrite(
    actor,
    current.projectId,
    async (project, session) => {
      const scope = workScope(project);
      const submittedAt = new Date();
      const milestone = await Milestone.findOneAndUpdate(
        {
          ...scope,
          _id: id,
          status: { $in: ["pending", "in_progress", "rejected"] },
        },
        {
          $set: {
            status: "pending_approval",
            submittedBy: actor._id,
            submittedAt,
          },
        },
        { session, returnDocument: "after" },
      );
      if (!milestone)
        throw new HttpError(
          409,
          "This milestone is already completed or awaiting approval",
        );
      const approval = await createApproval(
        scope,
        "milestone",
        milestone._id,
        actor._id,
        session,
        submittedAt,
      );
      await recordActivity(actor, "milestone.submitted", milestone, session);
      const notified = await notifyApproval(approval, undefined, session);
      return { milestone, approval, notified };
    },
  );
  publishChange("approval", approval);
  publishChange("activity", {
    organizationId: milestone.organizationId,
    projectId: milestone.projectId,
    resourceType: "milestone",
  });
  publishNotifications(approval, notified);
  return milestone;
}

export async function reconcileMilestoneApprovals() {
  const pending = Milestone.find({
    status: "pending_approval",
    submittedBy: { $ne: null },
  })
    .select("organizationId projectId submittedBy submittedAt")
    .lean()
    .cursor();
  for await (const milestone of pending) {
    const scope = {
      organizationId: milestone.organizationId,
      projectId: milestone.projectId,
    };
    const filter = {
      ...scope,
      type: "milestone" as const,
      resourceId: milestone._id,
      status: "pending" as const,
    };
    if (!milestone.submittedBy || (await Approval.exists(filter))) continue;
    await mongoose.connection.transaction(async (session) => {
      const project = await Project.updateOne(
        { _id: scope.projectId, organizationId: scope.organizationId },
        { $inc: { coordinationVersion: 1 } },
        { session, timestamps: false },
      );
      if (!project.matchedCount) return;
      const current = await Milestone.findOne({
        ...scope,
        _id: milestone._id,
        status: "pending_approval",
      }).session(session);
      if (
        current?.submittedBy &&
        !(await Approval.exists(filter).session(session))
      ) {
        await createApproval(
          scope,
          "milestone",
          current._id,
          current.submittedBy,
          session,
          current.submittedAt ?? current.updatedAt,
        );
      }
    });
  }
}

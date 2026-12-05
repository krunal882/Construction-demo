import { HttpError } from "../middleware/error.middleware";
import { Approval } from "../models/approval.model";
import { Milestone } from "../models/milestone.model";
import { applyInvoiceDecision } from "./contractor.service";
import { applyMaterialDecision } from "./inventory.service";
import {
  tenantId,
  withProjectWrite,
  workScope,
  type ProjectActor,
} from "./project-access.service";

export async function decideApproval(
  actor: ProjectActor,
  id: string,
  decision: "approved" | "rejected",
  comment: string,
) {
  const current = await Approval.findOne({
    _id: id,
    organizationId: tenantId(actor),
  }).select("projectId");
  if (!current) throw new HttpError(404, "Approval not found");
  return withProjectWrite(
    actor,
    current.projectId,
    async (project, session) => {
      const scope = workScope(project);
      const approval = await Approval.findOne({ ...scope, _id: id }).session(
        session,
      );
      if (!approval) throw new HttpError(404, "Approval not found");
      if (approval.status !== "pending")
        throw new HttpError(409, "This approval has already been decided");
      if (approval.requestedBy.equals(actor._id))
        throw new HttpError(403, "You cannot decide your own submission");

      const time = new Date();
      const decided = await Approval.findOneAndUpdate(
        { ...scope, _id: id, status: "pending" },
        {
          $set: {
            status: decision,
            reviewedBy: actor._id,
            reviewedAt: time,
            reviewerComment: comment,
          },
          $push: {
            history: {
              action: decision,
              actorId: actor._id,
              previousStatus: "pending",
              newStatus: decision,
              comment,
              timestamp: time,
            },
          },
        },
        { session, returnDocument: "after" },
      );
      if (!decided)
        throw new HttpError(409, "This approval has already been decided");

      switch (approval.type) {
        case "material_request":
          await applyMaterialDecision(
            scope,
            approval.resourceId,
            decision,
            actor._id,
            comment,
            session,
          );
          break;
        case "contractor_invoice":
          await applyInvoiceDecision(
            scope,
            approval.resourceId,
            decision,
            time,
            session,
          );
          break;
        case "milestone": {
          const accepted = decision === "approved";
          const result = await Milestone.updateOne(
            { ...scope, _id: approval.resourceId, status: "pending_approval" },
            {
              $set: {
                status: accepted ? "completed" : "rejected",
                completedAt: accepted ? time : null,
              },
            },
            { session },
          );
          if (!result.modifiedCount)
            throw new HttpError(
              409,
              "The milestone is no longer awaiting approval",
            );
          break;
        }
      }
      return decided;
    },
  );
}

import { Schema, model } from "mongoose";

export const approvalTypes = [
  "material_request",
  "contractor_invoice",
  "milestone",
] as const;
export const approvalStatuses = [
  "pending",
  "approved",
  "rejected",
  "cancelled",
] as const;
export type ApprovalType = (typeof approvalTypes)[number];
export type ApprovalStatus = (typeof approvalStatuses)[number];

const historySchema = new Schema(
  {
    action: {
      type: String,
      enum: ["submitted", "approved", "rejected", "cancelled"],
      required: true,
    },
    actorId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    previousStatus: { type: String, enum: approvalStatuses, default: null },
    newStatus: { type: String, enum: approvalStatuses, required: true },
    comment: { type: String, default: "", maxlength: 2000 },
    timestamp: { type: Date, required: true },
  },
  { _id: false },
);

const approvalSchema = new Schema(
  {
    organizationId: {
      type: Schema.Types.ObjectId,
      ref: "Organization",
      required: true,
    },
    projectId: { type: Schema.Types.ObjectId, ref: "Project", required: true },
    type: { type: String, enum: approvalTypes, required: true },
    resourceId: { type: Schema.Types.ObjectId, required: true },
    requestedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    requestedAt: { type: Date, required: true },
    status: {
      type: String,
      enum: approvalStatuses,
      default: "pending",
      required: true,
    },
    reviewedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    reviewedAt: { type: Date, default: null },
    reviewerComment: { type: String, default: "", maxlength: 2000 },
    history: { type: [historySchema], default: [] },
  },
  { timestamps: true, versionKey: false },
);

approvalSchema.index(
  { organizationId: 1, type: 1, resourceId: 1 },
  { unique: true, partialFilterExpression: { status: "pending" } },
);
approvalSchema.index({
  organizationId: 1,
  projectId: 1,
  status: 1,
  requestedAt: -1,
});
approvalSchema.index({
  organizationId: 1,
  type: 1,
  resourceId: 1,
  requestedAt: -1,
});
export const Approval = model("Approval", approvalSchema);

import { Schema, model } from "mongoose";

export const milestoneStatuses = [
  "pending",
  "in_progress",
  "pending_approval",
  "completed",
  "rejected",
] as const;

const milestoneSchema = new Schema(
  {
    organizationId: {
      type: Schema.Types.ObjectId,
      ref: "Organization",
      required: true,
    },
    projectId: { type: Schema.Types.ObjectId, ref: "Project", required: true },
    phaseId: { type: Schema.Types.ObjectId, ref: "Phase", required: true },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    description: { type: String, default: "", maxlength: 2000 },
    dueDate: { type: Date, required: true },
    status: {
      type: String,
      enum: milestoneStatuses,
      default: "pending",
      required: true,
    },
    submittedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    submittedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: false },
);

milestoneSchema.index({ organizationId: 1, projectId: 1, dueDate: 1 });
milestoneSchema.index({ organizationId: 1, projectId: 1, phaseId: 1 });
export const Milestone = model("Milestone", milestoneSchema);

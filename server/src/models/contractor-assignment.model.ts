import { Schema, model } from "mongoose";

export const assignmentStatuses = [
  "assigned",
  "in_progress",
  "completed",
  "cancelled",
] as const;

const assignmentSchema = new Schema(
  {
    organizationId: {
      type: Schema.Types.ObjectId,
      ref: "Organization",
      required: true,
    },
    projectId: { type: Schema.Types.ObjectId, ref: "Project", required: true },
    contractorId: {
      type: Schema.Types.ObjectId,
      ref: "Contractor",
      required: true,
    },
    phaseId: { type: Schema.Types.ObjectId, ref: "Phase", default: null },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    description: { type: String, default: "", maxlength: 2000 },
    agreedAmountPaise: {
      type: Number,
      required: true,
      min: 0,
      validate: Number.isSafeInteger,
    },
    startDate: { type: Date, required: true },
    expectedCompletionDate: { type: Date, required: true },
    status: {
      type: String,
      enum: assignmentStatuses,
      required: true,
      default: "assigned",
    },
    progress: { type: Number, required: true, min: 0, max: 100, default: 0 },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    revision: { type: Number, default: 0, select: false },
  },
  { timestamps: true, versionKey: false },
);

assignmentSchema.index({
  organizationId: 1,
  projectId: 1,
  contractorId: 1,
  status: 1,
});
assignmentSchema.index({ organizationId: 1, contractorId: 1, createdAt: -1 });
export const ContractorAssignment = model(
  "ContractorAssignment",
  assignmentSchema,
);

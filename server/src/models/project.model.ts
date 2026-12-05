import { Schema, model, type InferSchemaType } from "mongoose";

export const projectStatuses = [
  "planned",
  "in_progress",
  "on_hold",
  "completed",
  "cancelled",
] as const;

const projectSchema = new Schema(
  {
    organizationId: {
      type: Schema.Types.ObjectId,
      ref: "Organization",
      required: true,
    },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    description: { type: String, default: "", maxlength: 2000 },
    location: { type: String, required: true, trim: true, maxlength: 180 },
    budget: {
      type: Number,
      required: true,
      min: 0,
      validate: Number.isSafeInteger,
    },
    startDate: { type: Date, required: true },
    expectedCompletionDate: { type: Date, required: true },
    status: {
      type: String,
      enum: projectStatuses,
      required: true,
      default: "planned",
    },
    teamMembers: [{ type: Schema.Types.ObjectId, ref: "User" }],
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    coordinationVersion: { type: Number, default: 0, select: false },
  },
  { timestamps: true, versionKey: false },
);

projectSchema.index({ organizationId: 1, status: 1, name: 1 });
projectSchema.index({ organizationId: 1, teamMembers: 1, name: 1 });
export type ProjectFields = InferSchemaType<typeof projectSchema>;
export const Project = model("Project", projectSchema);

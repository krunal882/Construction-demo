import { Schema, model, type InferSchemaType } from "mongoose";

export const taskStatuses = [
  "todo",
  "in_progress",
  "in_review",
  "done",
] as const;
export const taskPriorities = ["low", "medium", "high", "urgent"] as const;
export type TaskStatus = (typeof taskStatuses)[number];

const taskSchema = new Schema(
  {
    organizationId: {
      type: Schema.Types.ObjectId,
      ref: "Organization",
      required: true,
    },
    projectId: { type: Schema.Types.ObjectId, ref: "Project", required: true },
    phaseId: { type: Schema.Types.ObjectId, ref: "Phase", default: null },
    milestoneId: {
      type: Schema.Types.ObjectId,
      ref: "Milestone",
      default: null,
    },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    description: { type: String, default: "", maxlength: 2000 },
    priority: {
      type: String,
      enum: taskPriorities,
      default: "medium",
      required: true,
    },
    status: {
      type: String,
      enum: taskStatuses,
      default: "todo",
      required: true,
    },
    assigneeIds: [{ type: Schema.Types.ObjectId, ref: "User" }],
    dependencyIds: [{ type: Schema.Types.ObjectId, ref: "Task" }],
    dueDate: { type: Date, required: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    completedAt: { type: Date, default: null },
    version: { type: Number, default: 1, required: true, min: 1 },
  },
  { timestamps: true, versionKey: false },
);

taskSchema.index({ organizationId: 1, projectId: 1, status: 1, dueDate: 1 });
taskSchema.index({ organizationId: 1, assigneeIds: 1, status: 1 });
taskSchema.index({ organizationId: 1, projectId: 1, priority: 1, dueDate: 1 });
taskSchema.index({ organizationId: 1, projectId: 1, dependencyIds: 1 });
export type TaskFields = InferSchemaType<typeof taskSchema>;
export const Task = model("Task", taskSchema);

import { Schema, model } from "mongoose";

const taskCommentSchema = new Schema(
  {
    organizationId: {
      type: Schema.Types.ObjectId,
      ref: "Organization",
      required: true,
    },
    projectId: { type: Schema.Types.ObjectId, ref: "Project", required: true },
    taskId: { type: Schema.Types.ObjectId, ref: "Task", required: true },
    authorId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    content: { type: String, required: true, trim: true, maxlength: 2000 },
  },
  { timestamps: true, versionKey: false },
);

taskCommentSchema.index({
  organizationId: 1,
  projectId: 1,
  taskId: 1,
  createdAt: -1,
  _id: -1,
});
export const TaskComment = model("TaskComment", taskCommentSchema);

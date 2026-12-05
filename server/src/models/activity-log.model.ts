import { Schema, model } from "mongoose";

const activitySchema = new Schema(
  {
    organizationId: { type: Schema.Types.ObjectId, default: null },
    projectId: Schema.Types.ObjectId,
    actorId: { type: Schema.Types.ObjectId, required: true },
    actorName: { type: String, required: true },
    actorRole: { type: String, required: true },
    action: { type: String, required: true },
    resourceType: { type: String, required: true },
    resourceId: { type: Schema.Types.ObjectId, required: true },
    description: { type: String, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

activitySchema.index({ organizationId: 1, projectId: 1, createdAt: -1 });
activitySchema.index({ organizationId: 1, actorId: 1, createdAt: -1 });
activitySchema.index({ organizationId: 1, resourceType: 1, resourceId: 1 });
export const ActivityLog = model("ActivityLog", activitySchema);

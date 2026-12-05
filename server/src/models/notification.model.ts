import { Schema, model } from "mongoose";

const notificationSchema = new Schema(
  {
    organizationId: { type: Schema.Types.ObjectId, required: true },
    userId: { type: Schema.Types.ObjectId, required: true },
    type: { type: String, required: true },
    title: { type: String, required: true },
    message: { type: String, required: true },
    projectId: Schema.Types.ObjectId,
    resourceType: String,
    resourceId: Schema.Types.ObjectId,
    isRead: { type: Boolean, default: false },
    readAt: Date,
    deduplicationKey: String,
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

notificationSchema.index({
  userId: 1,
  organizationId: 1,
  createdAt: -1,
  _id: -1,
});
notificationSchema.index({ userId: 1, organizationId: 1, isRead: 1 });
notificationSchema.index(
  { userId: 1, deduplicationKey: 1 },
  {
    unique: true,
    partialFilterExpression: { deduplicationKey: { $type: "string" } },
  },
);
export const Notification = model("Notification", notificationSchema);

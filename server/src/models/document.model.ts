import { Schema, model } from "mongoose";

export const documentCategories = [
  "blueprint",
  "site_photo",
  "invoice",
  "task_attachment",
  "project_document",
  "other",
] as const;
export const documentResources = ["task", "invoice"] as const;

const documentSchema = new Schema(
  {
    organizationId: { type: Schema.Types.ObjectId, required: true },
    projectId: { type: Schema.Types.ObjectId, required: true },
    uploadedBy: { type: Schema.Types.ObjectId, required: true },
    title: { type: String, required: true },
    description: String,
    category: { type: String, enum: documentCategories, required: true },
    originalName: { type: String, required: true },
    storedName: { type: String, required: true, select: false },
    mimeType: { type: String, required: true },
    size: { type: Number, required: true },
    resourceType: { type: String, enum: documentResources },
    resourceId: Schema.Types.ObjectId,
  },
  { timestamps: true },
);

documentSchema.index({ organizationId: 1, projectId: 1, createdAt: -1 });
documentSchema.index({
  organizationId: 1,
  projectId: 1,
  category: 1,
  createdAt: -1,
});
documentSchema.index({
  organizationId: 1,
  projectId: 1,
  resourceType: 1,
  resourceId: 1,
});
export const Document = model("Document", documentSchema);

import { Schema, model } from "mongoose";

export const materialRequestStatuses = [
  "pending_approval",
  "approved",
  "rejected",
  "cancelled",
  "partially_consumed",
  "consumed",
  "released",
] as const;

const requestSchema = new Schema(
  {
    organizationId: {
      type: Schema.Types.ObjectId,
      ref: "Organization",
      required: true,
    },
    projectId: { type: Schema.Types.ObjectId, ref: "Project", required: true },
    materialId: {
      type: Schema.Types.ObjectId,
      ref: "Material",
      required: true,
    },
    requestedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    quantity: {
      ...{
        type: Number,
        required: true,
        min: 0,
        validate: Number.isSafeInteger,
      },
      min: 1,
    },
    consumedQuantity: {
      ...{
        type: Number,
        required: true,
        min: 0,
        validate: Number.isSafeInteger,
      },
      default: 0,
    },
    releasedQuantity: {
      ...{
        type: Number,
        required: true,
        min: 0,
        validate: Number.isSafeInteger,
      },
      default: 0,
    },
    purpose: { type: String, required: true, maxlength: 2000 },
    requiredDate: { type: Date, required: true },
    status: {
      type: String,
      enum: materialRequestStatuses,
      required: true,
      default: "pending_approval",
    },
    idempotencyKey: {
      type: String,
      required: true,
      maxlength: 100,
      select: false,
    },
  },
  { timestamps: true, versionKey: false },
);

requestSchema.index(
  { organizationId: 1, requestedBy: 1, idempotencyKey: 1 },
  { unique: true },
);
requestSchema.index({
  organizationId: 1,
  projectId: 1,
  status: 1,
  createdAt: -1,
});
requestSchema.index({ organizationId: 1, materialId: 1, status: 1 });
export const MaterialRequest = model("MaterialRequest", requestSchema);

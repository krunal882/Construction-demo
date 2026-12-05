import { Schema, model } from "mongoose";

export const movementTypes = [
  "stock_in",
  "stock_out",
  "reservation",
  "reservation_release",
  "consumption",
  "adjustment",
] as const;
export type MovementType = (typeof movementTypes)[number];

const movementSchema = new Schema(
  {
    organizationId: {
      type: Schema.Types.ObjectId,
      ref: "Organization",
      required: true,
    },
    materialId: {
      type: Schema.Types.ObjectId,
      ref: "Material",
      required: true,
    },
    projectId: { type: Schema.Types.ObjectId, ref: "Project", default: null },
    materialRequestId: {
      type: Schema.Types.ObjectId,
      ref: "MaterialRequest",
      default: null,
    },
    type: { type: String, enum: movementTypes, required: true },
    quantity: {
      type: Number,
      required: true,
      min: 0,
      validate: Number.isSafeInteger,
    },
    stockDelta: {
      type: Number,
      required: true,
      validate: Number.isSafeInteger,
    },
    reservedDelta: {
      type: Number,
      required: true,
      validate: Number.isSafeInteger,
    },
    stockAfter: {
      type: Number,
      required: true,
      min: 0,
      validate: Number.isSafeInteger,
    },
    reservedAfter: {
      type: Number,
      required: true,
      min: 0,
      validate: Number.isSafeInteger,
    },
    unitCostPaise: { type: Number, min: 0, validate: Number.isSafeInteger },
    reason: { type: String, required: true, maxlength: 2000 },
    performedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    operationKey: { type: String, maxlength: 100, select: false },
    createdAt: { type: Date, required: true, default: Date.now },
  },
  { versionKey: false },
);

movementSchema.index({
  organizationId: 1,
  materialId: 1,
  createdAt: -1,
  _id: -1,
});
movementSchema.index({
  organizationId: 1,
  projectId: 1,
  createdAt: -1,
  _id: -1,
});
movementSchema.index(
  { organizationId: 1, materialId: 1, performedBy: 1, operationKey: 1 },
  {
    unique: true,
    partialFilterExpression: { operationKey: { $type: "string" } },
  },
);
export const InventoryMovement = model("InventoryMovement", movementSchema);

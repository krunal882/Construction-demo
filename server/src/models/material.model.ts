import { Schema, model } from "mongoose";

const materialSchema = new Schema(
  {
    organizationId: {
      type: Schema.Types.ObjectId,
      ref: "Organization",
      required: true,
    },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    sku: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      maxlength: 60,
    },
    category: { type: String, required: true, trim: true, maxlength: 120 },
    unit: { type: String, required: true, trim: true, maxlength: 40 },
    stockQuantity: {
      ...{
        type: Number,
        required: true,
        min: 0,
        validate: Number.isSafeInteger,
      },
      default: 0,
    },
    reservedQuantity: {
      ...{
        type: Number,
        required: true,
        min: 0,
        validate: Number.isSafeInteger,
      },
      default: 0,
    },
    reorderLevel: {
      ...{
        type: Number,
        required: true,
        min: 0,
        validate: Number.isSafeInteger,
      },
      default: 0,
    },
    unitCostPaise: {
      ...{
        type: Number,
        required: true,
        min: 0,
        validate: Number.isSafeInteger,
      },
      default: 0,
    },
    description: { type: String, default: "", maxlength: 2000 },
    isActive: { type: Boolean, default: true, required: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    revision: { type: Number, default: 0, select: false },
  },
  { timestamps: true, versionKey: false },
);

materialSchema.index({ organizationId: 1, sku: 1 }, { unique: true });
materialSchema.index({ organizationId: 1, isActive: 1, category: 1, name: 1 });
export const Material = model("Material", materialSchema);

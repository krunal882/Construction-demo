import { Schema, model } from "mongoose";

export const manualCategories = [
  "labour",
  "equipment",
  "transport",
  "site_operations",
  "miscellaneous",
] as const;
export const expenseCategories = [
  "material",
  "contractor",
  ...manualCategories,
] as const;
export const expenseSources = [
  "material_consumption",
  "contractor_payment",
  "manual",
] as const;

const schema = new Schema(
  {
    organizationId: { type: Schema.Types.ObjectId, required: true },
    projectId: { type: Schema.Types.ObjectId, required: true },
    category: { type: String, enum: expenseCategories, required: true },
    sourceType: { type: String, enum: expenseSources, required: true },
    sourceId: Schema.Types.ObjectId,
    description: { type: String, required: true, maxlength: 1000 },
    referenceNumber: { type: String, maxlength: 100 },
    amountPaise: {
      type: Number,
      required: true,
      min: 1,
      validate: Number.isSafeInteger,
    },
    expenseDate: { type: Date, required: true },
    recordedBy: { type: Schema.Types.ObjectId, required: true },
    idempotencyKey: { type: String, maxlength: 100, select: false },
    voidedAt: Date,
    voidedBy: Schema.Types.ObjectId,
    voidReason: { type: String, maxlength: 500 },
  },
  { timestamps: true, versionKey: false },
);

schema.index({ organizationId: 1, projectId: 1, expenseDate: -1, _id: -1 });
schema.index({ organizationId: 1, projectId: 1, category: 1, expenseDate: -1 });
schema.index({
  organizationId: 1,
  projectId: 1,
  sourceType: 1,
  expenseDate: -1,
});
schema.index(
  { organizationId: 1, sourceType: 1, sourceId: 1 },
  {
    unique: true,
    partialFilterExpression: { sourceId: { $type: "objectId" } },
  },
);
schema.index(
  { organizationId: 1, recordedBy: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: { idempotencyKey: { $type: "string" } },
  },
);
export const Expense = model("Expense", schema);

import { Schema, model } from "mongoose";

export const paymentMethods = [
  "bank_transfer",
  "cash",
  "cheque",
  "other",
] as const;

const schema = new Schema(
  {
    organizationId: { type: Schema.Types.ObjectId, required: true },
    projectId: { type: Schema.Types.ObjectId, required: true },
    contractorId: { type: Schema.Types.ObjectId, required: true },
    assignmentId: { type: Schema.Types.ObjectId, required: true },
    invoiceId: { type: Schema.Types.ObjectId, required: true },
    amountPaise: {
      type: Number,
      required: true,
      min: 1,
      validate: Number.isSafeInteger,
    },
    paymentDate: { type: Date, required: true },
    paymentMethod: { type: String, enum: paymentMethods, required: true },
    referenceNumber: { type: String, maxlength: 100, default: "" },
    notes: { type: String, maxlength: 1000, default: "" },
    recordedBy: { type: Schema.Types.ObjectId, required: true },
    idempotencyKey: {
      type: String,
      maxlength: 100,
      required: true,
      select: false,
    },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);

schema.index({ organizationId: 1, projectId: 1, paymentDate: -1, _id: -1 });
schema.index({ organizationId: 1, contractorId: 1, paymentDate: -1 });
schema.index({ organizationId: 1, invoiceId: 1, paymentDate: -1 });
schema.index(
  { organizationId: 1, recordedBy: 1, idempotencyKey: 1 },
  { unique: true },
);
export const ContractorPayment = model("ContractorPayment", schema);

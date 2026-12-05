import { Schema, model } from "mongoose";

export const invoiceStatuses = [
  "pending_approval",
  "approved",
  "rejected",
] as const;

const invoiceSchema = new Schema(
  {
    organizationId: {
      type: Schema.Types.ObjectId,
      ref: "Organization",
      required: true,
    },
    projectId: { type: Schema.Types.ObjectId, ref: "Project", required: true },
    contractorId: {
      type: Schema.Types.ObjectId,
      ref: "Contractor",
      required: true,
    },
    assignmentId: {
      type: Schema.Types.ObjectId,
      ref: "ContractorAssignment",
      required: true,
    },
    invoiceNumber: {
      type: String,
      required: true,
      uppercase: true,
      maxlength: 64,
    },
    description: { type: String, default: "", maxlength: 2000 },
    amountPaise: {
      ...{
        type: Number,
        required: true,
        min: 0,
        validate: Number.isSafeInteger,
      },
      min: 1,
    },
    status: {
      type: String,
      enum: invoiceStatuses,
      required: true,
      default: "pending_approval",
    },
    submittedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    submittedAt: { type: Date, required: true, default: Date.now },
    approvedAt: { type: Date, default: null },
    rejectedAt: { type: Date, default: null },
    paidAmountPaise: {
      type: Number,
      default: 0,
      min: 0,
      validate: Number.isSafeInteger,
    },
    paidAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: false },
);

invoiceSchema.index(
  { organizationId: 1, contractorId: 1, invoiceNumber: 1 },
  { unique: true },
);
invoiceSchema.index({
  organizationId: 1,
  projectId: 1,
  status: 1,
  submittedAt: -1,
});
invoiceSchema.index({ organizationId: 1, assignmentId: 1, status: 1 });
export const ContractorInvoice = model("ContractorInvoice", invoiceSchema);

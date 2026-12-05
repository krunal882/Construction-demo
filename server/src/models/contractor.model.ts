import { Schema, model } from "mongoose";

const contractorSchema = new Schema(
  {
    organizationId: {
      type: Schema.Types.ObjectId,
      ref: "Organization",
      required: true,
    },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    companyName: { type: String, required: true, trim: true, maxlength: 120 },
    contactPerson: { type: String, required: true, trim: true, maxlength: 120 },
    email: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      maxlength: 254,
    },
    phone: { type: String, default: "", maxlength: 40 },
    address: { type: String, default: "", maxlength: 300 },
    specialization: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },
    description: { type: String, default: "", maxlength: 2000 },
    isActive: { type: Boolean, default: true, required: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    revision: { type: Number, default: 0, select: false },
  },
  { timestamps: true, versionKey: false },
);

contractorSchema.index({ organizationId: 1, userId: 1 }, { unique: true });
contractorSchema.index({ organizationId: 1, isActive: 1, companyName: 1 });
export const Contractor = model("Contractor", contractorSchema);

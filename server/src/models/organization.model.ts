import { Schema, model, type InferSchemaType } from "mongoose";

const organizationSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    slug: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      unique: true,
      maxlength: 80,
      match: /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    },
    email: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      maxlength: 254,
      match: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
    },
    phone: { type: String, required: true, trim: true, maxlength: 40 },
    address: { type: String, required: true, trim: true, maxlength: 250 },
    isActive: { type: Boolean, default: true, required: true },
  },
  { timestamps: true, toJSON: { versionKey: false } },
);

organizationSchema.index({ isActive: 1, name: 1 });
export type OrganizationFields = InferSchemaType<typeof organizationSchema>;
export const Organization = model("Organization", organizationSchema);

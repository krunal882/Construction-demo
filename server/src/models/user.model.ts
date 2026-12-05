import bcrypt from "bcryptjs";
import {
  Schema,
  model,
  type HydratedDocument,
  type InferSchemaType,
} from "mongoose";
import { UserRole } from "../types/auth";

const userSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    email: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      unique: true,
      maxlength: 254,
      match: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
    },
    password: { type: String, required: true, select: false, minlength: 12 },
    role: { type: String, enum: Object.values(UserRole), required: true },
    organizationId: {
      type: Schema.Types.ObjectId,
      ref: "Organization",
      default: null,
    },
    phone: { type: String, default: "", trim: true, maxlength: 40 },
    isActive: { type: Boolean, default: true, required: true },
    lastLoginAt: { type: Date, default: null },
  },
  { timestamps: true },
);

export type UserFields = InferSchemaType<typeof userSchema>;

userSchema.index({ organizationId: 1, role: 1 });
userSchema.pre("validate", function () {
  const belongsToOrganization = this.organizationId != null;
  if (belongsToOrganization === (this.role === UserRole.SUPER_ADMIN)) {
    this.invalidate("organizationId", "Organization must match the user role");
  }
});
userSchema.pre("save", async function () {
  if (this.isModified("password")) {
    if (bcrypt.truncates(this.password))
      throw new Error("Password exceeds bcrypt's input limit");
    this.password = await bcrypt.hash(this.password, 12);
  }
});
userSchema.set("toJSON", {
  transform: (_document, result) => {
    delete (result as Partial<UserFields>).password;
    return result;
  },
});

export const User = model("User", userSchema);

export function publicUser(user: HydratedDocument<UserFields>) {
  return {
    id: user.id as string,
    name: user.name,
    email: user.email,
    role: user.role,
    organizationId: user.organizationId?.toString() ?? null,
    phone: user.phone ?? "",
    isActive: user.isActive,
    lastLoginAt: user.lastLoginAt ?? null,
  };
}

import bcrypt from "bcryptjs";
import type { CookieOptions, RequestHandler } from "express";
import jwt from "jsonwebtoken";
import { z } from "zod";
import type { Environment } from "../config/env";
import { sessionCookie } from "../middleware/auth.middleware";
import { HttpError } from "../middleware/error.middleware";
import { Organization } from "../models/organization.model";
import { publicUser, User } from "../models/user.model";
import { UserRole } from "../types/auth";
import { email } from "../utils/validation";

const credentials = z.strictObject({
  email,
  password: z
    .string()
    .min(1)
    .refine((value) => !bcrypt.truncates(value), "Password is too long"),
});
const fallbackHash = bcrypt.hash("Invalid credential fallback", 12);

export function authController(env: Environment) {
  const cookie: CookieOptions = {
    httpOnly: true,
    sameSite: "lax",
    secure: env.NODE_ENV === "production",
    path: "/api",
  };

  const login: RequestHandler = async (req, res) => {
    const input = credentials.parse(req.body);
    const user = await User.findOne({ email: input.email }).select("+password");
    const matches = await bcrypt.compare(
      input.password,
      user?.password ?? (await fallbackHash),
    );
    if (!user || !matches)
      throw new HttpError(401, "Invalid email or password");
    if (!user.isActive) throw new HttpError(403, "This account is inactive");

    const organization =
      user.role === UserRole.SUPER_ADMIN
        ? null
        : await Organization.findOne({
            _id: user.organizationId,
            isActive: true,
          });
    if (user.role !== UserRole.SUPER_ADMIN && !organization) {
      throw new HttpError(403, "This organization is inactive or unavailable");
    }

    user.lastLoginAt = new Date();
    await user.save();
    const token = jwt.sign({}, env.JWT_SECRET, {
      subject: user.id,
      issuer: "sitetrack",
      algorithm: "HS256",
      expiresIn: env.JWT_EXPIRES_IN_SECONDS,
    });
    res.cookie(sessionCookie, token, {
      ...cookie,
      maxAge: env.JWT_EXPIRES_IN_SECONDS * 1000,
    });
    res.json({
      success: true,
      data: {
        ...publicUser(user),
        organizationName: organization?.name ?? null,
      },
    });
  };

  const logout: RequestHandler = (_req, res) => {
    res.clearCookie(sessionCookie, cookie).json({ success: true, data: {} });
  };

  const me: RequestHandler = (req, res) => {
    if (!req.currentUser) throw new HttpError(401, "Sign in to continue");
    res.json({
      success: true,
      data: {
        ...publicUser(req.currentUser),
        organizationName: req.currentOrganization?.name ?? null,
      },
    });
  };
  return { login, logout, me };
}

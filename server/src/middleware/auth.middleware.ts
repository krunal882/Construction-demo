import type { RequestHandler } from "express";
import jwt from "jsonwebtoken";
import { isValidObjectId } from "mongoose";
import type { Environment } from "../config/env";
import { Organization } from "../models/organization.model";
import { User } from "../models/user.model";
import { UserRole } from "../types/auth";
import { HttpError } from "./error.middleware";

export const sessionCookie = "sitetrack_session";

export function readSession(token: unknown, env: Environment) {
  if (typeof token !== "string")
    throw new HttpError(401, "Sign in to continue");
  try {
    const claims = jwt.verify(token, env.JWT_SECRET, {
      algorithms: ["HS256"],
      issuer: "sitetrack",
    });
    if (
      typeof claims !== "string" &&
      claims.sub &&
      isValidObjectId(claims.sub) &&
      claims.exp
    ) {
      return { userId: claims.sub, expiresAt: claims.exp * 1000 };
    }
  } catch {
    throw new HttpError(401, "Your session has expired or is invalid");
  }
  throw new HttpError(401, "Invalid session");
}

export async function loadSession(session: ReturnType<typeof readSession>) {
  if (session.expiresAt <= Date.now())
    throw new HttpError(401, "Your session has expired");
  const user = await User.findById(session.userId);
  if (!user?.isActive) throw new HttpError(401, "Your account is unavailable");
  const organization =
    user.role === UserRole.SUPER_ADMIN
      ? undefined
      : await Organization.findOne({ _id: user.organizationId, isActive: true })
          .select("name")
          .lean();
  if (organization === null)
    throw new HttpError(401, "Your organization is unavailable");
  return { user, organization };
}

export function authenticate(env: Environment): RequestHandler {
  return async (req, _res, next) => {
    const { user, organization } = await loadSession(
      readSession(req.cookies[sessionCookie], env),
    );
    req.currentUser = user;
    if (organization) req.currentOrganization = organization;
    next();
  };
}

export function allowRoles(...roles: UserRole[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.currentUser) throw new HttpError(401, "Sign in to continue");
    if (!roles.includes(req.currentUser.role))
      throw new HttpError(403, "You do not have permission");
    next();
  };
}

export const adminScope: RequestHandler = (req, res, next) => {
  if (req.currentUser?.role === UserRole.SUPER_ADMIN) {
    res.locals.tenantScope = {};
  } else if (
    req.currentUser?.role === UserRole.ORGANIZATION_ADMIN &&
    req.currentUser.organizationId
  ) {
    res.locals.tenantScope = { organizationId: req.currentUser.organizationId };
  } else {
    throw new HttpError(403, "You do not have administrative access");
  }
  next();
};

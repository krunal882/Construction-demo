import type { RequestHandler } from "express";
import jwt from "jsonwebtoken";
import { isValidObjectId } from "mongoose";
import type { Environment } from "../config/env";
import { Organization } from "../models/organization.model";
import { User } from "../models/user.model";
import { UserRole } from "../types/auth";
import { HttpError } from "./error.middleware";

export const sessionCookie = "sitetrack_session";

export function authenticate(env: Environment): RequestHandler {
  return async (req, _res, next) => {
    const token: unknown = req.cookies[sessionCookie];
    if (typeof token !== "string")
      throw new HttpError(401, "Sign in to continue");

    let userId: string | undefined;
    try {
      const claims = jwt.verify(token, env.JWT_SECRET, {
        algorithms: ["HS256"],
        issuer: "sitetrack",
      });
      if (typeof claims !== "string") userId = claims.sub;
    } catch {
      throw new HttpError(401, "Your session has expired or is invalid");
    }
    if (!userId || !isValidObjectId(userId))
      throw new HttpError(401, "Invalid session");
    const user = await User.findById(userId);
    if (!user?.isActive)
      throw new HttpError(401, "Your account is unavailable");

    if (user.role !== UserRole.SUPER_ADMIN) {
      const organization = await Organization.findOne({
        _id: user.organizationId,
        isActive: true,
      })
        .select("name")
        .lean();
      if (!organization)
        throw new HttpError(401, "Your organization is unavailable");
      req.currentOrganization = organization;
    }
    req.currentUser = user;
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

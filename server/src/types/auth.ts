import type { HydratedDocument } from "mongoose";
import type { UserFields } from "../models/user.model";
import type { OrganizationFields } from "../models/organization.model";

export enum UserRole {
  SUPER_ADMIN = "super_admin",
  ORGANIZATION_ADMIN = "organization_admin",
  PROJECT_MANAGER = "project_manager",
  SITE_ENGINEER = "site_engineer",
  CONTRACTOR = "contractor",
}

export type TenantScope = {
  organizationId?: NonNullable<UserFields["organizationId"]>;
};

declare module "express-serve-static-core" {
  interface Request {
    currentUser?: HydratedDocument<UserFields>;
    currentOrganization?: Pick<OrganizationFields, "name">;
  }
  interface Locals {
    tenantScope: TenantScope;
  }
}

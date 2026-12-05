import { Router } from "express";
import type { Environment } from "../config/env";
import * as organization from "../controllers/organization.controller";
import {
  adminScope,
  allowRoles,
  authenticate,
} from "../middleware/auth.middleware";
import { UserRole } from "../types/auth";

export function organizationRoutes(env: Environment) {
  const router = Router();
  const superAdmin = allowRoles(UserRole.SUPER_ADMIN);
  router.use(
    authenticate(env),
    allowRoles(UserRole.SUPER_ADMIN, UserRole.ORGANIZATION_ADMIN),
    adminScope,
  );
  router.get("/", superAdmin, organization.list);
  router.post("/", superAdmin, organization.create);
  router.get("/:id", organization.get);
  router.patch("/:id", organization.update);
  router.patch("/:id/status", superAdmin, organization.setStatus);
  return router;
}

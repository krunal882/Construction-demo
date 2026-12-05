import { Router } from "express";
import type { Environment } from "../config/env";
import * as user from "../controllers/user.controller";
import {
  adminScope,
  allowRoles,
  authenticate,
} from "../middleware/auth.middleware";
import { UserRole } from "../types/auth";

export function userRoutes(env: Environment) {
  const router = Router();
  router.use(
    authenticate(env),
    allowRoles(UserRole.SUPER_ADMIN, UserRole.ORGANIZATION_ADMIN),
    adminScope,
  );
  router.get("/", user.list);
  router.post("/", user.create);
  router.get("/:id", user.get);
  router.patch("/:id", user.update);
  router.patch("/:id/status", user.setStatus);
  return router;
}

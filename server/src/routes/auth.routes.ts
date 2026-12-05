import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import type { Environment } from "../config/env";
import { authController } from "../controllers/auth.controller";
import { authenticate } from "../middleware/auth.middleware";

export function authRoutes(env: Environment) {
  const router = Router();
  const { login, logout, me } = authController(env);
  const loginLimit = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 20,
    skipSuccessfulRequests: true,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: {
      success: false,
      message: "Too many sign-in attempts. Try again in 15 minutes.",
    },
  });

  router.post("/login", loginLimit, login);
  router.post("/logout", logout);
  router.get("/me", authenticate(env), me);
  return router;
}

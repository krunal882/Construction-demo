import { financeRoutes } from "./routes/finance.routes";
import { collaborationRoutes } from "./routes/collaboration.routes";
import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import helmet from "helmet";
import mongoose from "mongoose";
import type { Environment } from "./config/env";
import {
  handleError,
  HttpError,
  notFound,
} from "./middleware/error.middleware";
import { authRoutes } from "./routes/auth.routes";
import { organizationRoutes } from "./routes/organization.routes";
import { projectWorkRoutes } from "./routes/project-work.routes";
import { operationsRoutes } from "./routes/operations.routes";
import { userRoutes } from "./routes/user.routes";

export function createApp(env: Environment) {
  const app = express();
  if (env.TRUSTED_PROXY_IPS?.length)
    app.set("trust proxy", env.TRUSTED_PROXY_IPS);
  app.disable("x-powered-by");
  app.use(helmet());
  app.use("/api", cors({ origin: env.FRONTEND_ORIGIN, credentials: true }));
  app.use("/api", (req, res, next) => {
    res.set("Cache-Control", "no-store");
    if (
      !["GET", "HEAD", "OPTIONS"].includes(req.method) &&
      req.get("origin") !== env.FRONTEND_ORIGIN
    ) {
      throw new HttpError(403, "Request origin is not allowed");
    }
    next();
  });
  app.use("/api", express.json({ limit: "32kb" }), cookieParser());
  app.get("/api/health", (_req, res) => {
    if (mongoose.connection.readyState !== 1)
      throw new HttpError(503, "Database is unavailable");
    res.json({ success: true, data: { status: "ok" } });
  });
  app.use("/api/auth", authRoutes(env));
  app.use("/api/organizations", organizationRoutes(env));
  app.use("/api/users", userRoutes(env));
  app.use("/api", financeRoutes(env));
  app.use("/api", projectWorkRoutes(env));
  app.use("/api", operationsRoutes(env));
  app.use("/api", collaborationRoutes(env));
  app.use(notFound);
  app.use(handleError);
  return app;
}

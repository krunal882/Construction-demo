import type {
  Server as HttpServer,
  IncomingMessage,
  ServerResponse,
} from "node:http";
import { Server } from "socket.io";
import type { Environment } from "../config/env";
import {
  readSession,
  loadSession,
  sessionCookie,
} from "../middleware/auth.middleware";
import { Project } from "../models/project.model";
import { Contractor } from "../models/contractor.model";
import { ContractorInvoice } from "../models/contractor-invoice.model";
import { Task } from "../models/task.model";
import { UserRole } from "../types/auth";
import { canViewBudget, projectScope } from "./project-access.service";
import type { ActivityTarget } from "./activity.service";

type Channel =
  | "task:created"
  | "task:updated"
  | "task:deleted"
  | "task:comment-created"
  | "project"
  | "activity"
  | "approval"
  | "inventory"
  | "finance"
  | "operations"
  | "document"
  | "notification"
  | "notification:created"
  | "access";
type Change = Partial<ActivityTarget> & {
  userId?: { toString(): string };
  version?: number;
  resourceType?: string | null;
  resourceId?: ActivityTarget["_id"] | null;
  requestedBy?: ActivityTarget["_id"];
  contractorUserId?: ActivityTarget["_id"];
  contractorId?: ActivityTarget["_id"];
};
type Session = ReturnType<typeof readSession>;
type SocketData = { session: Session };
type ClientEvents = Record<string, never>;
type ServerEvents = {
  change: (event: {
    type: Channel;
    id?: string;
    projectId?: string;
    version?: number;
  }) => void;
  "session:expired": () => void;
};
type RealtimeServer = Server<
  ClientEvents,
  ServerEvents,
  ClientEvents,
  SocketData
>;
let activeServer: RealtimeServer | undefined;

function allowedOrigin(req: IncomingMessage, frontend: URL) {
  if (req.headers.origin) return req.headers.origin === frontend.origin;
  // Same-origin browser polling GET requests can omit Origin.
  return (
    req.method === "GET" &&
    req.headers["sec-fetch-site"] === "same-origin" &&
    !req.headers.upgrade
  );
}

export function attachRealtime(server: HttpServer, env: Environment) {
  const frontend = new URL(env.FRONTEND_ORIGIN);
  const io: RealtimeServer = new Server(server, {
    path: "/api/socket.io",
    cors: { origin: frontend.origin, credentials: true },
    allowRequest: (req, callback) =>
      callback(null, allowedOrigin(req, frontend)),
  });
  io.engine.use(
    (req: IncomingMessage, res: ServerResponse, next: () => void) => {
      if (
        (req.headers.origin || req.headers.upgrade) &&
        req.headers.origin !== frontend.origin
      ) {
        res.writeHead(403).end();
        return;
      }
      next();
    },
  );
  io.use(async (socket, next) => {
    try {
      const cookie = socket.request.headers.cookie
        ?.split(";")
        .map((part) => part.trim())
        .find((part) => part.startsWith(sessionCookie + "="));
      const session = readSession(cookie?.slice(sessionCookie.length + 1), env);
      await loadSession(session);
      socket.data.session = session;
      next();
    } catch {
      next(new Error("Session unavailable"));
    }
  });
  io.on("connection", (socket) => {
    const session = socket.data.session;
    void socket.join("user:" + session.userId);
    const timer = setTimeout(
      () => {
        socket.emit("session:expired");
        socket.disconnect(true);
      },
      Math.max(0, session.expiresAt - Date.now()),
    );
    timer.unref();
    socket.once("disconnect", () => clearTimeout(timer));
  });
  activeServer = io;
  server.once("close", () => {
    if (activeServer === io) activeServer = undefined;
  });
  return io;
}

export function publishChange(type: Channel, change: Change = {}) {
  const io = activeServer;
  if (!io) return;
  void deliver(io, type, change).catch(() =>
    console.error("Live delivery failed", type),
  );
}

async function deliver(io: RealtimeServer, type: Channel, change: Change) {
  const sockets = change.userId
    ? await io.in("user:" + change.userId.toString()).fetchSockets()
    : await io.fetchSockets();
  await Promise.all(
    sockets.map(async (socket) => {
      const actor = await loadSession(socket.data.session).then(
        (session) => session.user,
        () => null,
      );
      if (!actor) {
        socket.emit("session:expired");
        socket.disconnect(true);
        return;
      }
      const administrative = actor.role === UserRole.SUPER_ADMIN;
      if (
        change.organizationId &&
        !administrative &&
        !actor.organizationId?.equals(change.organizationId)
      )
        return;
      if (type === "access") {
        socket.emit("change", { type });
        return;
      }
      if (
        change.projectId &&
        !(await Project.exists({
          _id: change.projectId,
          ...projectScope(actor),
        }))
      )
        return;

      if (type === "finance") {
        if (
          canViewBudget(actor) ||
          (actor.role === UserRole.CONTRACTOR &&
            change.contractorUserId?.equals(actor._id))
        ) {
          socket.emit("change", { type });
        }
        return;
      }
      if (type === "notification" || type === "notification:created") {
        socket.emit("change", { type });
        return;
      }
      if (
        type === "document" &&
        actor.role === UserRole.SITE_ENGINEER &&
        change.resourceType === "invoice"
      )
        return;
      if (
        type === "approval" &&
        actor.role === UserRole.SITE_ENGINEER &&
        !change.requestedBy?.equals(actor._id)
      )
        return;
      if (actor.role === UserRole.CONTRACTOR) {
        if (type.startsWith("task:")) {
          const allowed =
            type !== "task:deleted" &&
            (await Task.exists({
              _id: change._id,
              projectId: change.projectId,
              organizationId: actor.organizationId,
              assigneeIds: actor._id,
            }));
          if (!allowed) return;
        } else if (type === "document") {
          const scope = {
            _id: change.resourceId,
            organizationId: actor.organizationId,
            projectId: change.projectId,
          };
          if (change.resourceType === "task") {
            if (!(await Task.exists({ ...scope, assigneeIds: actor._id })))
              return;
          } else if (change.resourceType === "invoice") {
            const contractor = await Contractor.findOne({
              organizationId: actor.organizationId,
              userId: actor._id,
            }).select("_id");
            if (
              !contractor ||
              !(await ContractorInvoice.exists({
                ...scope,
                contractorId: contractor._id,
              }))
            )
              return;
          } else return;
        } else if (type === "operations" && change.contractorId) {
          if (
            !(await Contractor.exists({
              _id: change.contractorId,
              organizationId: actor.organizationId,
              userId: actor._id,
            }))
          )
            return;
        } else if (type === "project") {
          if (change.projectId) socket.emit("change", { type });
          return;
        } else if (
          type === "approval" &&
          change.requestedBy?.equals(actor._id)
        ) {
          socket.emit("change", { type });
          return;
        } else {
          return;
        }
      }
      if (
        type === "activity" &&
        !change.projectId &&
        !administrative &&
        actor.role !== UserRole.ORGANIZATION_ADMIN
      )
        return;
      if (
        type === "activity" &&
        actor.role === UserRole.SITE_ENGINEER &&
        !["project", "task", "phase", "milestone", "material_request"].includes(
          change.resourceType ?? "",
        )
      )
        return;
      if (
        type === "document" ||
        type === "operations" ||
        type === "approval" ||
        type === "inventory" ||
        type === "activity"
      ) {
        socket.emit("change", { type });
        return;
      }
      socket.emit("change", {
        type,
        id: change._id?.toString(),
        projectId: change.projectId?.toString(),
        version: change.version,
      });
    }),
  );
}

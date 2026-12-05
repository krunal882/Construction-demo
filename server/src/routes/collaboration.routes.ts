import { Router } from "express";
import type { Environment } from "../config/env";
import { authenticate } from "../middleware/auth.middleware";
import {
  listActivity,
  listNotifications,
  markAllRead,
  markRead,
  unreadCount,
} from "../controllers/collaboration.controller";
import {
  addDocument,
  allowUpload,
  deleteDocument,
  downloadDocument,
  getDocument,
  listDocuments,
} from "../controllers/document.controller";
import { receiveUpload } from "../services/document-storage.service";

export function collaborationRoutes(env: Environment) {
  const router = Router();
  const session = authenticate(env);
  router.get("/documents", session, listDocuments);
  router.post(
    "/documents",
    session,
    allowUpload,
    receiveUpload(env),
    addDocument(env),
  );
  router.get("/documents/:id", session, getDocument);
  router.get("/documents/:id/download", session, downloadDocument(env));
  router.delete("/documents/:id", session, deleteDocument(env));
  router.get("/notifications", session, listNotifications);
  router.get("/notifications/unread-count", session, unreadCount);
  router.patch("/notifications/read-all", session, markAllRead);
  router.patch("/notifications/:id/read", session, markRead);
  router.get("/activity-logs", session, listActivity);
  return router;
}

import { Router } from "express";
import type { Environment } from "../config/env";
import * as approvals from "../controllers/approval.controller";
import * as contractors from "../controllers/contractor.controller";
import * as inventory from "../controllers/inventory.controller";
import { allowRoles, authenticate } from "../middleware/auth.middleware";
import {
  projectManagers,
  taskCreators,
} from "../services/project-access.service";
import { UserRole } from "../types/auth";

export function operationsRoutes(env: Environment) {
  const router = Router();
  const admin = allowRoles(UserRole.ORGANIZATION_ADMIN);
  const manage = allowRoles(...projectManagers);
  const contractor = allowRoles(UserRole.CONTRACTOR);
  const readOps = allowRoles(UserRole.SUPER_ADMIN, ...taskCreators);
  const request = allowRoles(...taskCreators);
  const ledger = allowRoles(UserRole.SUPER_ADMIN, ...projectManagers);
  const invoiceReader = allowRoles(
    UserRole.SUPER_ADMIN,
    ...projectManagers,
    UserRole.CONTRACTOR,
  );

  router.use(
    [
      "/contractors",
      "/contractor-assignments",
      "/invoices",
      "/materials",
      "/material-requests",
      "/inventory-movements",
      "/approvals",
    ],
    authenticate(env),
  );
  router.get("/contractors", contractors.listContractors);
  router.post("/contractors", admin, contractors.addContractor);
  router.get(
    "/contractors/account-options",
    admin,
    contractors.listContractorAccounts,
  );
  router.get("/contractors/:id", contractors.getContractor);
  router.patch("/contractors/:id", admin, contractors.editContractor);
  router.patch(
    "/contractors/:id/status",
    admin,
    contractors.setContractorStatus,
  );
  router.get("/contractor-assignments", contractors.listAssignments);
  router.post("/contractor-assignments", manage, contractors.addAssignment);
  router.get("/contractor-assignments/:id", contractors.getAssignment);
  router.patch(
    "/contractor-assignments/:id",
    manage,
    contractors.editAssignment,
  );
  router.get("/contractor-assignments/:id/progress", contractors.listProgress);
  router.post(
    "/contractor-assignments/:id/progress",
    contractor,
    contractors.addProgress,
  );
  router.get("/invoices", invoiceReader, contractors.listInvoices);
  router.get("/invoices/:id", invoiceReader, contractors.getInvoice);
  router.post("/invoices", contractor, contractors.addInvoice);

  router.get("/materials", readOps, inventory.listMaterials);
  router.post("/materials", admin, inventory.addMaterial);
  router.get("/materials/:id", readOps, inventory.getMaterial);
  router.patch("/materials/:id", admin, inventory.editMaterial);
  router.patch("/materials/:id/status", admin, inventory.setMaterialStatus);
  router.post("/materials/:id/adjustments", admin, inventory.adjustMaterial);
  router.get("/materials/:id/movements", ledger, inventory.listMovements);
  router.get("/inventory-movements", ledger, inventory.listMovements);
  router.get("/material-requests", readOps, inventory.listRequests);
  router.post("/material-requests", request, inventory.addRequest);
  router.get("/material-requests/:id", readOps, inventory.getRequest);
  router.post(
    "/material-requests/:id/cancel",
    request,
    inventory.reservationAction("cancel"),
  );
  router.post(
    "/material-requests/:id/consume",
    manage,
    inventory.reservationAction("consume"),
  );
  router.post(
    "/material-requests/:id/release",
    manage,
    inventory.reservationAction("release"),
  );

  router.get("/approvals", readOps, approvals.listApprovals);
  router.get("/approvals/:id", readOps, approvals.getApproval);
  router.post(
    "/approvals/:id/approve",
    manage,
    approvals.decisionHandler("approved"),
  );
  router.post(
    "/approvals/:id/reject",
    manage,
    approvals.decisionHandler("rejected"),
  );
  return router;
}

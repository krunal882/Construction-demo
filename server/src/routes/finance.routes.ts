import { Router } from "express";
import type { Environment } from "../config/env";
import * as finance from "../controllers/finance.controller";
import { allowRoles, authenticate } from "../middleware/auth.middleware";
import { projectManagers } from "../services/project-access.service";
import { UserRole } from "../types/auth";

export function financeRoutes(env: Environment) {
  const router = Router();
  const session = authenticate(env);
  const read = allowRoles(UserRole.SUPER_ADMIN, ...projectManagers);
  const manage = allowRoles(...projectManagers);
  const readPayments = allowRoles(
    UserRole.SUPER_ADMIN,
    ...projectManagers,
    UserRole.CONTRACTOR,
  );

  router.get("/dashboard", session, finance.getDashboard);
  router.get("/expenses", session, read, finance.listExpenses);
  router.post("/expenses", session, manage, finance.addExpense);
  router.get("/expenses/:id", session, read, finance.getExpense);
  router.post("/expenses/:id/void", session, manage, finance.voidExpense);
  router.get("/payments", session, readPayments, finance.listPayments);
  router.post(
    "/invoices/:id/payments",
    session,
    manage,
    finance.addInvoicePayment,
  );
  router.get(
    "/invoices/:id/payments",
    session,
    readPayments,
    finance.listInvoicePayments,
  );
  router.get(
    "/financial-summary",
    session,
    read,
    finance.listFinancialSummaries,
  );
  router.get(
    "/projects/:id/financial-summary",
    session,
    read,
    finance.getFinancialSummary,
  );
  return router;
}

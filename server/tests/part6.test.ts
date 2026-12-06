import { randomBytes } from "node:crypto";
import mongoose from "mongoose";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { readEnvironment } from "../src/config/env";
import { Approval } from "../src/models/approval.model";
import { ContractorInvoice } from "../src/models/contractor-invoice.model";
import { ContractorPayment } from "../src/models/contractor-payment.model";
import { Expense } from "../src/models/expense.model";
import { InventoryMovement } from "../src/models/inventory-movement.model";
import { Material } from "../src/models/material.model";
import { MaterialRequest } from "../src/models/material-request.model";
import { Organization } from "../src/models/organization.model";
import { Project } from "../src/models/project.model";
import { Task } from "../src/models/task.model";
import { User } from "../src/models/user.model";
import { seedDemoData } from "../src/seed-demo";
import {
  financialSummaries,
  reportProjects,
} from "../src/services/financial-summary.service";
import { reconcileConsumptionExpenses } from "../src/services/expense.service";
import { startTestDatabase } from "./test-database";

describe("runtime configuration", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("requires a deployment secret and an HTTPS origin in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("MONGODB_URI", "mongodb://localhost:27018/sitetrack");
    vi.stubEnv("FRONTEND_ORIGIN", "https://sitetrack.example");
    vi.stubEnv("JWT_SECRET", "");
    expect(() => readEnvironment()).toThrow("JWT_SECRET");
    vi.stubEnv("JWT_SECRET", randomBytes(32).toString("hex"));
    vi.stubEnv("FRONTEND_ORIGIN", "http://sitetrack.example");
    expect(() => readEnvironment()).toThrow("FRONTEND_ORIGIN");
    vi.stubEnv("FRONTEND_ORIGIN", "https://sitetrack.example");
    expect(readEnvironment().NODE_ENV).toBe("production");
  });

  it("accepts only explicit reverse proxy IP addresses", () => {
    vi.stubEnv("MONGODB_URI", "mongodb://localhost:27018/sitetrack");
    vi.stubEnv("FRONTEND_ORIGIN", "https://sitetrack.example");
    vi.stubEnv("JWT_SECRET", randomBytes(32).toString("hex"));
    vi.stubEnv("TRUSTED_PROXY_IPS", "");
    expect(readEnvironment().TRUSTED_PROXY_IPS).toEqual([]);
    vi.stubEnv("TRUSTED_PROXY_IPS", "127.0.0.1, ::1");
    expect(readEnvironment().TRUSTED_PROXY_IPS).toEqual(["127.0.0.1", "::1"]);

    for (const value of ["true", "1", "127.0.0.1, unknown"]) {
      vi.stubEnv("TRUSTED_PROXY_IPS", value);
      expect(() => readEnvironment()).toThrow("TRUSTED_PROXY_IPS");
    }
  });
});

describe("demo data and global financial scope", () => {
  const password = "Demo-" + randomBytes(18).toString("hex");
  let closeDatabase: Awaited<ReturnType<typeof startTestDatabase>>;
  beforeAll(async () => {
    closeDatabase = await startTestDatabase();
    await seedDemoData(password);
  });
  afterAll(async () => {
    await closeDatabase?.();
  });

  it("can seed twice while preserving balances, fixture identities and expense sources", async () => {
    async function snapshot() {
      const models = [
        Organization,
        Project,
        User,
        Task,
        Material,
        MaterialRequest,
        InventoryMovement,
        Approval,
        ContractorInvoice,
        ContractorPayment,
        Expense,
      ];
      return Promise.all(
        models.map(async (Model) =>
          (
            await mongoose.connection
              .collection(Model.collection.name)
              .find({}, { projection: { _id: 1 } })
              .sort({ _id: 1 })
              .toArray()
          ).map((row) => String(row._id)),
        ),
      );
    }
    const first = await snapshot();
    expect(first.map((rows) => rows.length)).toEqual([
      3, 10, 38, 100, 55, 18, 85, 48, 18, 3, 29,
    ]);
    await seedDemoData(password);
    expect(await snapshot()).toEqual(first);

    const [material, movements, invoices, payments, expenses, projects] =
      await Promise.all([
        Material.find().lean(),
        InventoryMovement.find().lean(),
        ContractorInvoice.find().lean(),
        ContractorPayment.find().lean(),
        Expense.find().lean(),
        Project.find().lean(),
      ]);
    const same = (a: { toString(): string }, b: { toString(): string }) =>
      String(a) === String(b);
    for (const item of material) {
      const ledger = movements.filter(
        (row) =>
          row.materialId.equals(item._id) &&
          same(row.organizationId, item.organizationId),
      );
      expect(ledger.reduce((sum, row) => sum + row.stockDelta, 0)).toBe(
        item.stockQuantity,
      );
      expect(ledger.reduce((sum, row) => sum + row.reservedDelta, 0)).toBe(
        item.reservedQuantity,
      );
      expect(item.reservedQuantity).toBeLessThanOrEqual(item.stockQuantity);
    }
    for (const invoice of invoices) {
      const paid = payments
        .filter((payment) => same(payment.invoiceId, invoice._id))
        .reduce((sum, payment) => sum + payment.amountPaise, 0);
      expect(invoice.paidAmountPaise ?? 0).toBe(paid);
      expect(paid).toBeLessThanOrEqual(invoice.amountPaise);
      expect(!!invoice.paidAt).toBe(paid === invoice.amountPaise);
    }
    for (const payment of payments) {
      const invoice = invoices.find((invoice) =>
        same(invoice._id, payment.invoiceId),
      );
      expect(invoice?.status).toBe("approved");
      expect(String(invoice?.projectId)).toBe(String(payment.projectId));
      expect(String(invoice?.organizationId)).toBe(
        String(payment.organizationId),
      );
      const linked = expenses.filter(
        (row) =>
          row.sourceType === "contractor_payment" &&
          row.sourceId?.equals(payment._id),
      );
      expect(linked).toHaveLength(1);
      expect(linked[0]?.amountPaise).toBe(payment.amountPaise);
    }
    for (const movement of movements.filter(
      (row) => row.type === "consumption",
    )) {
      const linked = expenses.filter(
        (row) =>
          row.sourceType === "material_consumption" &&
          row.sourceId?.equals(movement._id),
      );
      expect(linked).toHaveLength(movement.unitCostPaise ? 1 : 0);
      if (movement.unitCostPaise)
        expect(linked[0]?.amountPaise).toBe(
          movement.unitCostPaise * movement.quantity,
        );
    }
    for (const expense of expenses) {
      expect(
        projects.some(
          (project) =>
            same(project._id, expense.projectId) &&
            same(project.organizationId, expense.organizationId),
        ),
      ).toBe(true);
      if (expense.sourceType === "contractor_payment") {
        expect(
          payments.some((payment) => expense.sourceId?.equals(payment._id)),
        ).toBe(true);
      }
      if (expense.sourceType === "material_consumption") {
        expect(
          movements.some(
            (movement) =>
              movement.type === "consumption" &&
              expense.sourceId?.equals(movement._id),
          ),
        ).toBe(true);
      }
    }
    expect(await reconcileConsumptionExpenses()).toEqual({
      inserted: 0,
      issues: [],
    });
  }, 120000);

  it("excludes financial records whose project belongs to a different tenant even in global reports", async () => {
    const actor = await User.findOne({
      email: "superadmin@example.com",
    }).orFail();
    const projects = await reportProjects(actor, {});
    const target = projects[0]!;
    const unrelated = projects.find(
      (project) => !project.organizationId.equals(target.organizationId),
    )!;
    const before = await financialSummaries(projects);
    const inconsistent = await Expense.create({
      organizationId: unrelated.organizationId,
      projectId: target._id,
      category: "equipment",
      sourceType: "manual",
      description: "Historical import with mismatched identifiers",
      amountPaise: 12345,
      expenseDate: new Date(),
      recordedBy: actor._id,
    });
    try {
      expect(await financialSummaries(projects)).toEqual(before);
    } finally {
      await Expense.deleteOne({ _id: inconsistent._id });
    }
  });
});

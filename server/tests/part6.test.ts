import { randomBytes } from "node:crypto";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import mongoose from "mongoose";
import request from "supertest";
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
import { createApp } from "../src/app";
import { Approval } from "../src/models/approval.model";
import { ContractorAssignment } from "../src/models/contractor-assignment.model";
import { ContractorInvoice } from "../src/models/contractor-invoice.model";
import { ContractorPayment } from "../src/models/contractor-payment.model";
import { ContractorProgress } from "../src/models/contractor-progress.model";
import { Document } from "../src/models/document.model";
import { Expense } from "../src/models/expense.model";
import { InventoryMovement } from "../src/models/inventory-movement.model";
import { Material } from "../src/models/material.model";
import { MaterialRequest } from "../src/models/material-request.model";
import { Organization } from "../src/models/organization.model";
import { Project } from "../src/models/project.model";
import { Task } from "../src/models/task.model";
import { User } from "../src/models/user.model";
import { seedDemoData } from "../src/seed-demo";
import { demoProjectRecordId } from "../src/seed-projects";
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
  let uploadDir: string;
  beforeAll(async () => {
    closeDatabase = await startTestDatabase();
    uploadDir = await mkdtemp(join(tmpdir(), "sitetrack-demo-uploads-"));
    await seedDemoData(password, { UPLOAD_DIR: uploadDir });
  });
  afterAll(async () => {
    try {
      await closeDatabase?.();
    } finally {
      if (uploadDir) await rm(uploadDir, { recursive: true, force: true });
    }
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
        ContractorAssignment,
        ContractorProgress,
        ContractorInvoice,
        ContractorPayment,
        Expense,
        Document,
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
      3, 10, 38, 100, 55, 22, 89, 53, 22, 19, 19, 3, 29, 23,
    ]);
    const files = (await readdir(uploadDir)).sort();
    expect(files).toHaveLength(23);
    await seedDemoData(password, { UPLOAD_DIR: uploadDir });
    expect(await snapshot()).toEqual(first);
    expect((await readdir(uploadDir)).sort()).toEqual(files);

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

  it("provides scoped downloads and mobilization records on the later demo projects", async () => {
    const origin = "http://localhost:5173";
    const app = createApp({
      NODE_ENV: "test",
      PORT: 4000,
      MONGODB_URI: "",
      JWT_SECRET: randomBytes(32).toString("hex"),
      JWT_EXPIRES_IN_SECONDS: 3600,
      FRONTEND_ORIGIN: origin,
      UPLOAD_DIR: uploadDir,
    });
    const login = async (email: string) => {
      const user = request.agent(app);
      await user
        .post("/api/auth/login")
        .set("Origin", origin)
        .send({ email, password })
        .expect(200);
      return user;
    };
    const [admin, contractor, foreignAdmin] = await Promise.all([
      login("admin.northfield@example.com"),
      login("contractor.northfield@example.com"),
      login("admin.summit@example.com"),
    ]);
    const riverside = String(demoProjectRecordId("northfield", 3));
    const planned = String(demoProjectRecordId("northfield", 2));

    for (const projectId of [riverside, planned]) {
      const documents = await admin
        .get("/api/documents")
        .query({ projectId })
        .expect(200);
      expect(documents.body.data).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ title: "Site logistics brief" }),
        ]),
      );
      const assignments = await admin
        .get("/api/contractor-assignments")
        .query({ projectId })
        .expect(200);
      expect(assignments.body.data).toEqual([
        expect.objectContaining({ title: "Site access and mobilization" }),
      ]);
      const materials = await admin
        .get("/api/material-requests")
        .query({ projectId })
        .expect(200);
      expect(materials.body.data).toEqual([
        expect.objectContaining({ quantity: 8, status: "pending_approval" }),
      ]);
    }

    const invoices = await contractor
      .get("/api/invoices")
      .query({ projectId: riverside })
      .expect(200);
    expect(invoices.body.data).toEqual([
      expect.objectContaining({
        status: "pending_approval",
        amountPaise: 96000,
      }),
    ]);
    const documents = await contractor
      .get("/api/documents")
      .query({ projectId: riverside })
      .expect(200);
    expect(documents.body.data).toEqual([
      expect.objectContaining({
        title: "Interim measurement notes",
        resourceType: "invoice",
      }),
    ]);
    const download = `/api/documents/${documents.body.data[0].id}/download`;
    await contractor
      .get(download)
      .expect("Content-Type", /application\/pdf/)
      .expect(
        "Content-Disposition",
        /attachment.*interim-measurement-notes\.pdf/,
      )
      .expect(200);
    await foreignAdmin.get(download).expect(404);
    const taskDocuments = await contractor
      .get("/api/documents")
      .query({ category: "task_attachment" })
      .expect(200);
    expect(taskDocuments.body.data).toEqual([
      expect.objectContaining({ title: "Field inspection checklist" }),
    ]);
  });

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

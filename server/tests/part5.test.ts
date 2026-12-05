import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import jwt from "jsonwebtoken";
import { Types } from "mongoose";
import { io, type Socket } from "socket.io-client";
import request from "supertest";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { createApp } from "../src/app";
import type { Environment } from "../src/config/env";
import { ActivityLog } from "../src/models/activity-log.model";
import { Approval } from "../src/models/approval.model";
import { Contractor } from "../src/models/contractor.model";
import { ContractorAssignment } from "../src/models/contractor-assignment.model";
import { ContractorInvoice } from "../src/models/contractor-invoice.model";
import { ContractorPayment } from "../src/models/contractor-payment.model";
import { Expense } from "../src/models/expense.model";
import { InventoryMovement } from "../src/models/inventory-movement.model";
import { Material } from "../src/models/material.model";
import { MaterialRequest } from "../src/models/material-request.model";
import { Milestone } from "../src/models/milestone.model";
import { Notification } from "../src/models/notification.model";
import { Organization } from "../src/models/organization.model";
import { Phase } from "../src/models/phase.model";
import { Project } from "../src/models/project.model";
import { Task } from "../src/models/task.model";
import { User } from "../src/models/user.model";
import { reconcileConsumptionExpenses } from "../src/services/expense.service";
import { attachRealtime } from "../src/services/realtime.service";
import { UserRole } from "../src/types/auth";
import { startTestDatabase } from "./test-database";

const env: Environment = {
  NODE_ENV: "test",
  PORT: 4012,
  MONGODB_URI: "",
  JWT_SECRET: "test-finance-" + randomUUID(),
  JWT_EXPIRES_IN_SECONDS: 3600,
  FRONTEND_ORIGIN: "http://localhost:5173",
};
const roles = {
  root: UserRole.SUPER_ADMIN,
  admin: UserRole.ORGANIZATION_ADMIN,
  manager: UserRole.PROJECT_MANAGER,
  second: UserRole.PROJECT_MANAGER,
  engineer: UserRole.SITE_ENGINEER,
  supplier: UserRole.CONTRACTOR,
  other: UserRole.CONTRACTOR,
  foreign: UserRole.ORGANIZATION_ADMIN,
};
type Actor = keyof typeof roles;
const users = new Map<Actor, Types.ObjectId>();
const user = (actor: Actor) => users.get(actor)!;
const sockets: Socket[] = [];
let organizationId: Types.ObjectId;
let foreignId: Types.ObjectId;
let supplierId: Types.ObjectId;
let otherId: Types.ObjectId;
let projectId: Types.ObjectId;
let hiddenId: Types.ObjectId;
let zeroId: Types.ObjectId;
let foreignProjectId: Types.ObjectId;
let base: string;
let ioServer: ReturnType<typeof attachRealtime>;
let closeDatabase: Awaited<ReturnType<typeof startTestDatabase>>;

function cookie(actor: Actor) {
  return (
    "sitetrack_session=" +
    jwt.sign({}, env.JWT_SECRET, {
      subject: String(user(actor)),
      issuer: "sitetrack",
      expiresIn: 3600,
    })
  );
}

function call(
  actor: Actor,
  method: "get" | "post" | "patch" | "delete",
  route: string,
) {
  const client = request(base);
  return client[method]("/api" + route)
    .set("Origin", env.FRONTEND_ORIGIN)
    .set("Cookie", cookie(actor));
}

const date = "2025-05-15";
const expenseData = (extra?: object) => ({
  projectId: String(projectId),
  category: "equipment",
  description: "Crane rental for the west lift",
  expenseDate: date,
  amountPaise: 5400,
  idempotencyKey: randomUUID(),
  ...extra,
});
function expense(actor: Actor = "admin", extra?: object) {
  return call(actor, "post", "/expenses").send(expenseData(extra));
}
function payment(
  actor: Actor,
  invoiceId: string,
  amountPaise: number,
  key = randomUUID(),
) {
  return call(actor, "post", "/invoices/" + invoiceId + "/payments").send({
    amountPaise,
    paymentDate: date,
    paymentMethod: "bank_transfer",
    referenceNumber: "FIXTURE-REF",
    idempotencyKey: key,
  });
}

async function assignment(contractorId = supplierId) {
  return ContractorAssignment.create({
    organizationId,
    projectId,
    contractorId,
    title: "Steel deck fabrication",
    status: "in_progress",
    progress: 45,
    agreedAmountPaise: 20000000,
    startDate: new Date("2025-01-01"),
    expectedCompletionDate: new Date("2028-03-15"),
    createdBy: user("admin"),
  });
}
async function invoice(
  status: "approved" | "pending_approval" | "rejected" = "approved",
  contractorId = supplierId,
  projectAssignment?: Awaited<ReturnType<typeof assignment>>,
) {
  const assigned = projectAssignment ?? (await assignment(contractorId));
  const row = await ContractorInvoice.create({
    organizationId,
    projectId,
    contractorId,
    assignmentId: assigned._id,
    amountPaise: 5000000,
    invoiceNumber: randomUUID(),
    status,
    submittedBy: user(contractorId.equals(supplierId) ? "supplier" : "other"),
  });
  if (status === "pending_approval") {
    await Approval.create({
      organizationId,
      projectId,
      type: "contractor_invoice",
      resourceId: row._id,
      requestedBy: user("supplier"),
      requestedAt: new Date(),
    });
  }
  return row;
}

async function materialRequest(cost = 1234) {
  const material = await Material.create({
    organizationId,
    sku: randomUUID(),
    name: "Forged brackets",
    category: "hardware",
    unit: "piece",
    unitCostPaise: cost,
    stockQuantity: 70,
    createdBy: user("admin"),
  });
  const result = await call("engineer", "post", "/material-requests")
    .send({
      projectId,
      materialId: material.id,
      quantity: 40,
      purpose: "Fit temporary site supports",
      requiredDate: "2031-04-15",
      idempotencyKey: randomUUID(),
    })
    .expect(201);
  const id = result.body.data.id as string;
  const approval = await Approval.findOne({
    organizationId,
    resourceId: id,
    type: "material_request",
  }).orFail();
  return { id, approval, material };
}

beforeAll(async () => {
  closeDatabase = await startTestDatabase();
  const server = createServer(createApp(env));
  ioServer = attachRealtime(server, env);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("Test server unavailable");
  base = "http://127.0.0.1:" + address.port;
  const tenant = { phone: "555-0100", address: "1 Test Road" };
  organizationId = (
    await Organization.create({
      ...tenant,
      name: "Alder Test",
      slug: "alder-test",
      email: "alder@example.com",
    })
  )._id;
  foreignId = (
    await Organization.create({
      ...tenant,
      name: "Cinder Test",
      slug: "cinder-test",
      email: "cinder@example.com",
    })
  )._id;
  for (const [name, role] of Object.entries(roles) as [Actor, UserRole][]) {
    const row = await User.create({
      name,
      role,
      password: "FinanceTestPassword123",
      email: name + "@example.com",
      organizationId:
        name === "root"
          ? null
          : name === "foreign"
            ? foreignId
            : organizationId,
    });
    users.set(name, row._id);
  }
  async function contractor(owner: "supplier" | "other") {
    return Contractor.create({
      organizationId,
      userId: user(owner),
      companyName: owner + " Fabricators",
      contactPerson: owner,
      email: owner + "@example.com",
      specialization: "Decks",
      createdBy: user("admin"),
    });
  }
  supplierId = (await contractor("supplier"))._id;
  otherId = (await contractor("other"))._id;
});

beforeEach(async () => {
  await Promise.all([
    Project.deleteMany({}),
    Task.deleteMany({}),
    Phase.deleteMany({}),
    Milestone.deleteMany({}),
    Approval.deleteMany({}),
    Material.deleteMany({}),
    MaterialRequest.deleteMany({}),
    InventoryMovement.deleteMany({}),
    ContractorAssignment.deleteMany({}),
    ContractorInvoice.deleteMany({}),
    ContractorPayment.deleteMany({}),
    Expense.deleteMany({}),
    ActivityLog.deleteMany({}),
    Notification.deleteMany({}),
  ]);
  const fields = {
    location: "Test yard",
    startDate: new Date("2025-01-01"),
    expectedCompletionDate: new Date("2032-01-01"),
    organizationId,
    createdBy: user("admin"),
  };
  projectId = (
    await Project.create({
      ...fields,
      name: "Alder Office",
      status: "in_progress",
      budget: 10000000,
      teamMembers: (
        ["manager", "second", "engineer", "supplier", "other"] as const
      ).map(user),
    })
  )._id;
  hiddenId = (
    await Project.create({
      ...fields,
      name: "Restricted Yard",
      budget: 2000000,
    })
  )._id;
  zeroId = (
    await Project.create({ ...fields, name: "Unallocated Annex", budget: 0 })
  )._id;
  foreignProjectId = (
    await Project.create({
      ...fields,
      organizationId: foreignId,
      name: "Cinder Yard",
      budget: 9000000,
      createdBy: user("foreign"),
    })
  )._id;
});

afterEach(() => {
  for (const socket of sockets.splice(0)) socket.disconnect();
  vi.restoreAllMocks();
});
afterAll(async () => {
  await ioServer?.close();
  await closeDatabase?.();
});

describe("expenses and material costs", () => {
  it("records manual expenses, authorizes list and detail, and voids manual costs with an audit entry", async () => {
    const created = await expense("manager").expect(201);
    const id = created.body.data.id;
    await expense("admin", {
      projectId: String(hiddenId),
      amountPaise: 300,
    }).expect(201);
    await expense("admin", {
      category: "transport",
      amountPaise: 1200,
      description: "Haulage reference",
    }).expect(201);
    await expense("manager", { projectId: String(hiddenId) }).expect(404);
    for (const actor of ["engineer", "supplier", "root"] as const)
      await expense(actor).expect(403);
    await call("foreign", "get", "/expenses/" + id).expect(404);
    await call("engineer", "get", "/expenses").expect(403);
    await call("supplier", "get", "/financial-summary").expect(403);
    const sorted = await call("manager", "get", "/expenses")
      .query({
        sort: "amountPaise",
        order: "asc",
        limit: 1,
        page: 2,
        from: date,
        to: date,
      })
      .expect(200);
    expect(sorted.body.pagination.total).toBe(2);
    expect(sorted.body.data[0].id).toBe(id);
    const filtered = await call("root", "get", "/expenses")
      .query({
        organizationId: String(organizationId),
        category: "transport",
        search: "haulage",
      })
      .expect(200);
    expect(filtered.body.data).toHaveLength(1);
    expect(filtered.body.data[0].sourceType).toBe("manual");
    await call("manager", "post", `/expenses/${id}/void`)
      .send({ reason: "Entered against the wrong site charge" })
      .expect(200);
    await call("manager", "post", `/expenses/${id}/void`)
      .send({ reason: "Repeated correction attempt" })
      .expect(409);
    expect(
      await ActivityLog.countDocuments({
        resourceId: id,
        action: "expense.voided",
      }),
    ).toBe(1);
    const summary = await call(
      "manager",
      "get",
      `/projects/${projectId}/financial-summary`,
    ).expect(200);
    expect(summary.body.data.actualExpensesPaise).toBe(1200);
  });

  it("rejects invalid money and reserved sources, and deduplicates manual submissions", async () => {
    for (const amountPaise of [0, -1, 0.5, Number.MAX_SAFE_INTEGER + 1])
      await expense("admin", { amountPaise }).expect(400);
    await expense("admin", { category: "contractor" }).expect(400);
    await expense("admin", { sourceType: "material_consumption" }).expect(400);
    await expense("admin", { expenseDate: "2025-02-31" }).expect(400);
    const body = expenseData();
    await call("admin", "post", "/expenses").send(body).expect(201);
    await call("admin", "post", "/expenses").send(body).expect(200);
    await call("admin", "post", "/expenses")
      .send({ ...body, amountPaise: 50 })
      .expect(409);
    expect(await Expense.countDocuments()).toBe(1);
  });

  it("costs consumption at the movement's historic unit price and reconciles missing expenses exactly once", async () => {
    const { id, approval, material } = await materialRequest();
    expect(await Expense.countDocuments()).toBe(0);
    await call("manager", "post", `/approvals/${approval.id}/approve`)
      .send({ comment: "Measured on site" })
      .expect(200);
    expect(await Expense.countDocuments()).toBe(0);
    const input = {
      quantity: 4,
      reason: "Install site rigging",
      operationKey: randomUUID(),
    };
    await call("manager", "post", `/material-requests/${id}/consume`)
      .send(input)
      .expect(200);
    await call("manager", "post", `/material-requests/${id}/consume`)
      .send(input)
      .expect(200);
    const movement = await InventoryMovement.findOne({
      organizationId,
      materialRequestId: id,
      type: "consumption",
    }).orFail();
    const row = await Expense.findOne({
      organizationId,
      sourceId: movement._id,
    }).orFail();
    expect(row.amountPaise).toBe(4936);
    expect(row.expenseDate).toEqual(movement.createdAt);
    await call("manager", "post", `/expenses/${row.id}/void`)
      .send({ reason: "Attempt to void automatic expenses" })
      .expect(409);
    const copy = row.toObject();
    delete (copy as Partial<typeof copy>)._id;
    await expect(Expense.create(copy)).rejects.toMatchObject({ code: 11000 });
    await Material.updateOne(
      { organizationId, _id: material._id },
      { unitCostPaise: 9999 },
    );
    expect((await Expense.findById(row._id).orFail()).amountPaise).toBe(4936);
    await Expense.deleteOne({ _id: row._id, organizationId });
    expect(await reconcileConsumptionExpenses()).toEqual({
      inserted: 1,
      issues: [],
    });
    expect(await reconcileConsumptionExpenses()).toEqual({
      inserted: 0,
      issues: [],
    });
    expect(
      (
        await Expense.findOne({
          organizationId,
          sourceId: movement._id,
        }).orFail()
      ).amountPaise,
    ).toBe(4936);
    await InventoryMovement.updateOne(
      { organizationId, _id: movement._id },
      { $unset: { unitCostPaise: 1 } },
    );
    expect((await reconcileConsumptionExpenses()).issues[0]).toContain(
      movement.id,
    );
  });

  it("rolls back consumption if its expense cannot be saved and permits zero-cost consumption", async () => {
    const paid = await materialRequest(Number.MAX_SAFE_INTEGER);
    await call("manager", "post", `/approvals/${paid.approval.id}/approve`)
      .send({})
      .expect(200);
    await call("manager", "post", `/material-requests/${paid.id}/consume`)
      .send({ quantity: 2, operationKey: randomUUID() })
      .expect(409);
    expect(
      (await Material.findById(paid.material.id).orFail()).stockQuantity,
    ).toBe(70);
    expect(
      await InventoryMovement.countDocuments({ type: "consumption" }),
    ).toBe(0);
    expect(await Expense.countDocuments()).toBe(0);
    const free = await materialRequest(0);
    await call("manager", "post", `/approvals/${free.approval.id}/approve`)
      .send({})
      .expect(200);
    await call("manager", "post", `/material-requests/${free.id}/consume`)
      .send({ quantity: 2 })
      .expect(200);
    expect(
      await InventoryMovement.countDocuments({ type: "consumption" }),
    ).toBe(1);
    expect(await Expense.countDocuments()).toBe(0);
  });
});

describe("contractor payments", () => {
  it("keeps approval and payment state separate and creates one expense and notification per recorded payment", async () => {
    const row = await invoice("pending_approval");
    await payment("manager", row.id, 100).expect(409);
    const approval = await Approval.findOne({ resourceId: row._id }).orFail();
    await call("manager", "post", `/approvals/${approval.id}/approve`)
      .send({})
      .expect(200);
    expect(await Expense.countDocuments()).toBe(0);
    const key = randomUUID();
    const first = await payment("manager", row.id, 1250000, key).expect(201);
    const repeated = await payment("manager", row.id, 1250000, key).expect(200);
    expect(repeated.body.data.id).toBe(first.body.data.id);
    await payment("manager", row.id, 1250001, key).expect(409);
    const current = (
      await call("supplier", "get", "/invoices/" + row.id).expect(200)
    ).body.data;
    expect(current).toMatchObject({
      status: "approved",
      paymentStatus: "partially_paid",
      paidAmountPaise: 1250000,
      outstandingAmountPaise: 3750000,
      paidAt: null,
    });
    await payment("second", row.id, 3750000).expect(201);
    const full = (
      await call("manager", "get", "/invoices/" + row.id).expect(200)
    ).body.data;
    expect(full).toMatchObject({
      status: "approved",
      paymentStatus: "paid",
      outstandingAmountPaise: 0,
      paidAmountPaise: 5000000,
    });
    expect(full.paidAt).toBeTruthy();
    expect(
      await Expense.countDocuments({ sourceType: "contractor_payment" }),
    ).toBe(2);
    expect(
      await Notification.countDocuments({
        type: "contractor_payment",
        userId: user("supplier"),
      }),
    ).toBe(2);
    expect(
      await ActivityLog.countDocuments({
        action: "contractor_payment.recorded",
      }),
    ).toBe(2);
    expect(
      await ActivityLog.countDocuments({
        action: "contractor_invoice.fully_paid",
        resourceId: row._id,
      }),
    ).toBe(1);
  });

  it("prevents overpayments under concurrent requests", async () => {
    const row = await invoice();
    await payment("admin", row.id, 2000000).expect(201);
    const [outcomes, summaryReads] = await Promise.all([
      Promise.all([
        payment("manager", row.id, 2500000),
        payment("second", row.id, 2000000),
      ]),
      Promise.all(
        Array.from({ length: 4 }, () =>
          call(
            "manager",
            "get",
            `/projects/${projectId}/financial-summary`,
          ).expect(200),
        ),
      ),
    ]);
    for (const result of summaryReads)
      expect(result.body.data.projectedCommittedCostPaise).toBe(5000000);
    expect(outcomes.map((result) => result.status).sort()).toEqual([201, 409]);
    const updated = await ContractorInvoice.findById(row._id).orFail();
    const payments = await ContractorPayment.find({ invoiceId: row._id });
    expect(payments).toHaveLength(2);
    expect(payments.reduce((total, item) => total + item.amountPaise, 0)).toBe(
      updated.paidAmountPaise,
    );
    expect(updated.paidAmountPaise).toBeLessThanOrEqual(updated.amountPaise);
    expect(
      await Expense.countDocuments({ sourceType: "contractor_payment" }),
    ).toBe(2);
  });

  it("rejects invalid and unauthorized recordings, and scopes payment history to the invoice owner", async () => {
    const row = await invoice();
    const rejected = await invoice("rejected");
    await payment("admin", rejected.id, 100).expect(409);
    await payment("manager", row.id, 0).expect(400);
    await payment("manager", row.id, -1).expect(400);
    await payment("manager", row.id, 5000001).expect(409);
    for (const actor of ["supplier", "engineer", "root"] as const)
      await payment(actor, row.id, 100).expect(403);
    await payment("foreign", row.id, 100).expect(404);
    await payment("manager", row.id, 100).expect(201);
    const path = `/invoices/${row.id}/payments`;
    expect(
      (await call("supplier", "get", path).expect(200)).body.data,
    ).toHaveLength(1);
    await call("other", "get", path).expect(404);
    await call("foreign", "get", path).expect(404);
    await call("engineer", "get", "/payments").expect(403);
    expect(
      (
        await call("other", "get", "/payments")
          .query({ contractorId: String(supplierId) })
          .expect(200)
      ).body.data,
    ).toEqual([]);
  });

  it("rolls back payment, invoice, audit and notification together when expense persistence fails", async () => {
    const row = await invoice();
    vi.spyOn(Expense.prototype, "save").mockRejectedValueOnce(
      new Error("Injected expense failure"),
    );
    await payment("manager", row.id, 100).expect(500);
    expect(
      (await ContractorInvoice.findById(row._id).orFail()).paidAmountPaise,
    ).toBe(0);
    expect(await ContractorPayment.countDocuments()).toBe(0);
    expect(await Expense.countDocuments()).toBe(0);
    expect(await Notification.countDocuments()).toBe(0);
    expect(await ActivityLog.countDocuments()).toBe(0);
  });
});

describe("project summaries and dashboards", () => {
  it("uses actual expenses and remaining commitments with zero-budget and overrun handling", async () => {
    const row = await invoice();
    await payment("manager", row.id, 1000000).expect(201);
    const { id, approval } = await materialRequest(100000);
    await call("manager", "post", `/approvals/${approval.id}/approve`)
      .send({})
      .expect(200);
    await call("manager", "post", `/material-requests/${id}/consume`)
      .send({ quantity: 10 })
      .expect(200);
    await expense("admin", { amountPaise: 8500000 }).expect(201);
    await expense("admin", {
      projectId: String(zeroId),
      amountPaise: 300,
    }).expect(201);
    const data = (
      await call(
        "manager",
        "get",
        `/projects/${projectId}/financial-summary`,
      ).expect(200)
    ).body.data;
    expect(data).toMatchObject({
      budgetPaise: 10000000,
      actualExpensesPaise: 10500000,
      materialExpensesPaise: 1000000,
      contractorExpensesPaise: 1000000,
      otherExpensesPaise: 8500000,
      outstandingInvoicesPaise: 4000000,
      projectedCommittedCostPaise: 14500000,
      remainingBudgetPaise: -500000,
      overBudgetPaise: 500000,
      utilizationPercentage: 105,
      overBudget: true,
    });
    const zero = (
      await call(
        "admin",
        "get",
        `/projects/${zeroId}/financial-summary`,
      ).expect(200)
    ).body.data;
    expect(zero).toMatchObject({
      budgetPaise: 0,
      actualExpensesPaise: 300,
      remainingBudgetPaise: -300,
      utilizationPercentage: null,
      overBudget: true,
    });
    await call(
      "manager",
      "get",
      `/projects/${hiddenId}/financial-summary`,
    ).expect(404);
    await call(
      "foreign",
      "get",
      `/projects/${projectId}/financial-summary`,
    ).expect(404);
    await call("engineer", "get", "/financial-summary").expect(403);
  });

  it("aggregates scoped operational data, charts and role-specific financial fields", async () => {
    const assigned = await assignment();
    await assignment();
    await invoice("approved", supplierId, assigned);
    await invoice("approved", otherId);
    const phase = await Phase.create({
      organizationId,
      projectId,
      name: "Fit-out",
      order: 1,
      startDate: new Date("2025-01-01"),
      endDate: new Date("2031-01-01"),
    });
    await Milestone.create({
      organizationId,
      projectId,
      phaseId: phase._id,
      title: "Historic milestone",
      dueDate: new Date("2025-01-02"),
    });
    for (const status of ["todo", "done", "in_progress"] as const) {
      await Task.create({
        organizationId,
        projectId,
        createdBy: user("manager"),
        dueDate: new Date("2031-01-01"),
        title: status + " fabrication",
        status,
        assigneeIds: [user(status === "in_progress" ? "other" : "supplier")],
      });
    }
    await materialRequest();
    await expense("admin").expect(201);
    const scoped = (
      await call("manager", "get", "/dashboard")
        .query({ projectId: String(projectId) })
        .expect(200)
    ).body.data;
    expect(scoped.metrics).toMatchObject({
      totalProjects: 1,
      activeSites: 1,
      contractors: 2,
      totalTasks: 3,
      pendingTasks: 2,
      delayedMilestones: 1,
      pendingMaterialRequests: 1,
      overallProgress: 33,
    });
    expect(scoped.financials).toMatchObject({
      budgetPaise: 10000000,
      actualExpensesPaise: 5400,
      outstandingInvoicesPaise: 10000000,
    });
    expect(
      scoped.taskStatus.reduce(
        (sum: number, item: { count: number }) => sum + item.count,
        0,
      ),
    ).toBe(3);
    expect(scoped.financials.projects[0].actualExpensesPaise).toBe(
      scoped.financials.actualExpensesPaise,
    );
    await call("foreign", "get", "/dashboard")
      .query({ projectId: String(projectId) })
      .expect(404);
    await call("manager", "get", "/dashboard")
      .query({ projectId: String(hiddenId) })
      .expect(404);
    await call("manager", "get", "/dashboard")
      .query({ organizationId: String(organizationId) })
      .expect(403);
    const engineer = (await call("engineer", "get", "/dashboard").expect(200))
      .body.data;
    expect(engineer).not.toHaveProperty("financials");
    expect(engineer.metrics.delayedMilestones).toBe(1);
    const contractor = (await call("supplier", "get", "/dashboard").expect(200))
      .body.data;
    expect(contractor).not.toHaveProperty("financials");
    expect(contractor.metrics).not.toHaveProperty("pendingMaterialRequests");
    expect(contractor.metrics).toMatchObject({
      totalTasks: 2,
      pendingTasks: 1,
      overallProgress: 50,
    });
    expect(contractor.contractor).toMatchObject({
      assignments: 2,
      reportedProgress: 45,
      approvedAmountPaise: 5000000,
      outstandingAmountPaise: 5000000,
    });
    const global = (
      await call("root", "get", "/dashboard")
        .query({ organizationId: String(foreignId) })
        .expect(200)
    ).body.data;
    expect(global.metrics).toMatchObject({
      totalProjects: 1,
      totalTasks: 0,
      overallProgress: 0,
    });
    expect(global.financials.projects[0].id).toBe(String(foreignProjectId));
    expect(global.financials).toMatchObject({
      budgetPaise: 9000000,
      actualExpensesPaise: 0,
    });
    await call("root", "get", "/dashboard")
      .query({
        organizationId: String(foreignId),
        projectId: String(projectId),
      })
      .expect(404);
  });
});

it("emits generic finance events only to the project financial roles and the invoice owner", async () => {
  const row = await invoice();
  async function connect(actor: Actor) {
    const events: { type: string }[] = [];
    const socket = io(base, {
      path: "/api/socket.io",
      transports: ["websocket"],
      autoConnect: false,
      extraHeaders: { Cookie: cookie(actor), Origin: env.FRONTEND_ORIGIN },
    });
    sockets.push(socket);
    socket.on("change", (event: { type: string }) => events.push(event));
    await new Promise<void>((resolve, reject) => {
      socket.once("connect", resolve);
      socket.once("connect_error", reject);
      socket.connect();
    });
    return events;
  }
  const [manager, owner, other, engineer, foreign] = await Promise.all(
    (["manager", "supplier", "other", "engineer", "foreign"] as const).map(
      connect,
    ),
  );
  await payment("manager", row.id, 100).expect(201);
  await vi.waitFor(() => expect(owner).toContainEqual({ type: "finance" }));
  await vi.waitFor(() => expect(manager).toContainEqual({ type: "finance" }));
  for (const events of [other, engineer, foreign])
    expect(events.some((event) => event.type === "finance")).toBe(false);
});

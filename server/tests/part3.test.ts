import { randomBytes, randomUUID } from "node:crypto";
import { Types } from "mongoose";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { Approval } from "../src/models/approval.model";
import { ContractorAssignment } from "../src/models/contractor-assignment.model";
import { ContractorInvoice } from "../src/models/contractor-invoice.model";
import { InventoryMovement } from "../src/models/inventory-movement.model";
import { Material } from "../src/models/material.model";
import { MaterialRequest } from "../src/models/material-request.model";
import { Milestone } from "../src/models/milestone.model";
import { Organization } from "../src/models/organization.model";
import { Phase } from "../src/models/phase.model";
import { Project } from "../src/models/project.model";
import { User } from "../src/models/user.model";
import { reconcileMilestoneApprovals } from "../src/services/approval-record.service";
import { UserRole } from "../src/types/auth";
import { startTestDatabase } from "./test-database";

const origin = "http://localhost:5173";
const secret = "Part3" + randomBytes(16).toString("hex");
const app = createApp({
  NODE_ENV: "test",
  PORT: 4010,
  MONGODB_URI: "",
  JWT_SECRET: randomBytes(32).toString("hex"),
  JWT_EXPIRES_IN_SECONDS: 3600,
  FRONTEND_ORIGIN: origin,
});
const roles = {
  root: UserRole.SUPER_ADMIN,
  admin: UserRole.ORGANIZATION_ADMIN,
  manager: UserRole.PROJECT_MANAGER,
  engineerA: UserRole.SITE_ENGINEER,
  engineerB: UserRole.SITE_ENGINEER,
  contractorA: UserRole.CONTRACTOR,
  contractorB: UserRole.CONTRACTOR,
  contractorC: UserRole.CONTRACTOR,
  foreignAdmin: UserRole.ORGANIZATION_ADMIN,
  foreignContractor: UserRole.CONTRACTOR,
};
type Actor = keyof typeof roles;
const users = new Map<Actor, Types.ObjectId>();
const cookies = new Map<Actor, string>();
const user = (actor: Actor) => users.get(actor)!;
let close: (() => Promise<void>) | undefined;
let org: Types.ObjectId;
let foreignOrg: Types.ObjectId;
let projectA: string;
let projectB: string;
let foreignProject: string;
let materialId: string;
let profileA: string;
let profileB: string;
let profileForeign: string;

const details = {
  startDate: "2031-01-01",
  expectedCompletionDate: "2031-03-01",
  description: "Site preparations",
};
const materialInput = {
  name: "Cement bags",
  category: "Concrete",
  unit: "bag",
  stockQuantity: 100,
  unitCostPaise: 37500,
  reorderLevel: 30,
};
const profileInput = {
  companyName: "Alder Electrical",
  contactPerson: "Robin Alder",
  email: "crew@example.com",
  specialization: "Electrical",
};
const reqInput = (
  projectId: string,
  quantity: number,
  idempotencyKey = randomUUID(),
  id = materialId,
) => ({
  projectId,
  materialId: id,
  quantity,
  idempotencyKey,
  purpose: "Pour slab",
  requiredDate: "2031-02-15",
});

function call(
  actor: Actor,
  method: "get" | "post" | "patch",
  url: string,
  body?: object,
) {
  const client = request(app);
  const test = client[method](`/api${url}`)
    .set("Origin", origin)
    .set("Cookie", cookies.get(actor)!);
  return body === undefined ? test : test.send(body);
}
async function material(actor: Actor = "admin", sku = randomUUID()) {
  const response = await call(actor, "post", "/materials", {
    ...materialInput,
    sku,
  }).expect(201);
  return response.body.data.id as string;
}
async function submit(
  actor: Actor = "engineerA",
  projectId = projectA,
  quantity = 30,
) {
  const result = await call(
    actor,
    "post",
    "/material-requests",
    reqInput(projectId, quantity),
  ).expect(201);
  return result.body.data.id as string;
}
async function profile(actor: Actor, requester: Actor = "admin") {
  const response = await call(requester, "post", "/contractors", {
    ...profileInput,
    companyName: `${actor} Electrical`,
    userId: String(user(actor)),
  }).expect(201);
  return response.body.data.id as string;
}
async function assignment(
  contractorId = profileA,
  projectId = projectA,
  amount = 100000,
) {
  const response = await call("admin", "post", "/contractor-assignments", {
    ...details,
    title: "Electrical rough-in",
    projectId,
    contractorId,
    agreedAmountPaise: amount,
  }).expect(201);
  return response.body.data.id as string;
}
async function enterProgress(actor: Actor, id: string) {
  await call(actor, "post", `/contractor-assignments/${id}/progress`, {
    progress: 50,
    description: "Rough-in complete",
  }).expect(201);
}
const invoiceBody = (
  assignmentId: string,
  amountPaise: number,
  invoiceNumber: string = randomUUID(),
) => ({
  assignmentId,
  amountPaise,
  invoiceNumber,
  description: "Interim stage",
});
const approvalOf = (
  id: string,
  type:
    | "material_request"
    | "contractor_invoice"
    | "milestone" = "material_request",
) =>
  Approval.findOne({ resourceId: id, type })
    .sort({ requestedAt: -1, _id: -1 })
    .orFail();
async function decide(
  id: string,
  action: "approve" | "reject",
  actor: Actor = "admin",
) {
  const approval = await approvalOf(id);
  return call(actor, "post", `/approvals/${approval.id}/${action}`, {
    comment: "Checked against the work plan",
  });
}
async function stock() {
  return Material.findById(materialId).orFail();
}

beforeAll(async () => {
  close = await startTestDatabase();
  const tenant = {
    name: "Alder Construction",
    email: "ops@example.com",
    phone: "555-0101",
    address: "Test avenue",
  };
  org = (await Organization.create({ ...tenant, slug: "operations" }))._id;
  foreignOrg = (
    await Organization.create({ ...tenant, slug: "other-operations" })
  )._id;
  for (const [name, role] of Object.entries(roles) as [Actor, UserRole][]) {
    const email = `${name.toLowerCase()}@example.com`;
    const organizationId =
      name === "root" ? null : name.startsWith("foreign") ? foreignOrg : org;
    const account = await User.create({
      organizationId,
      name,
      role,
      email,
      password: secret,
    });
    users.set(name, account._id);
    const login = await request(app)
      .post("/api/auth/login")
      .set("Origin", origin)
      .send({ email, password: secret })
      .expect(200);
    cookies.set(
      name,
      (login.headers["set-cookie"] as unknown as string[])[0].split(";")[0],
    );
  }
  profileA = await profile("contractorA");
  profileB = await profile("contractorB");
  profileForeign = await profile("foreignContractor", "foreignAdmin");
});
afterAll(async () => {
  await close?.();
});

beforeEach(async () => {
  async function project(
    name: string,
    organizationId: Types.ObjectId,
    teamMembers: Types.ObjectId[],
  ) {
    return (
      await Project.create({
        ...details,
        name,
        organizationId,
        teamMembers,
        location: "South yard",
        budget: 5000000,
        createdBy: organizationId.equals(org)
          ? user("admin")
          : user("foreignAdmin"),
      })
    ).id as string;
  }
  projectA = await project("Alpha", org, [
    user("engineerA"),
    user("manager"),
    user("contractorA"),
  ]);
  projectB = await project("Bravo", org, [
    user("engineerB"),
    user("contractorB"),
  ]);
  foreignProject = await project("Foreign", foreignOrg, [
    user("foreignContractor"),
  ]);
  materialId = await material();
});

describe("contractor profiles, work and invoices", () => {
  it("permits profile creation, rejects invalid links and duplicates, and guards the linked role", async () => {
    await call("admin", "post", "/contractors", {
      ...profileInput,
      userId: String(user("engineerA")),
    }).expect(400);
    await call("admin", "post", "/contractors", {
      ...profileInput,
      userId: String(user("foreignContractor")),
    }).expect(400);
    await call("admin", "post", "/contractors", {
      ...profileInput,
      userId: String(user("contractorA")),
    }).expect(409);
    await call("admin", "patch", `/users/${user("contractorA")}`, {
      role: "site_engineer",
    }).expect(409);
    const own = await call(
      "contractorA",
      "get",
      `/contractors/${profileA}`,
    ).expect(200);
    expect(own.body.data).not.toHaveProperty("password");
  });

  it("keeps assignment creation within the tenant and adds eligible contractors using the project team", async () => {
    const own = await assignment(profileB);
    expect(
      (await Project.findById(projectA).orFail()).teamMembers.map(String),
    ).toContain(String(user("contractorB")));
    await call("admin", "post", "/contractor-assignments", {
      ...details,
      projectId: projectA,
      contractorId: profileForeign,
      title: "Blocked",
      agreedAmountPaise: 100,
    }).expect(404);
    await call("admin", "post", "/contractor-assignments", {
      ...details,
      projectId: foreignProject,
      contractorId: profileForeign,
      title: "Blocked",
      agreedAmountPaise: 100,
    }).expect(404);
    await call("manager", "get", `/contractor-assignments/${own}`).expect(200);
    await call(
      "manager",
      "get",
      `/contractor-assignments/${await assignment(profileB, projectB)}`,
    ).expect(404);
  });

  it("restricts contractor work to owners and hides financial fields from Site Engineers", async () => {
    const own = await assignment();
    const other = await assignment(profileB);
    await call("contractorA", "get", `/contractor-assignments/${own}`).expect(
      200,
    );
    await call("contractorA", "get", `/contractor-assignments/${other}`).expect(
      404,
    );
    await call("contractorA", "patch", `/contractor-assignments/${own}`, {
      agreedAmountPaise: 1,
    }).expect(403);
    const result = await call(
      "engineerA",
      "get",
      `/contractor-assignments/${own}`,
    ).expect(200);
    expect(result.body.data).not.toHaveProperty("agreedAmountPaise");
    await call("engineerA", "get", "/invoices").expect(403);
    await call("manager", "get", `/contractors?projectId=${projectB}`).expect(
      404,
    );
    const list = await call(
      "contractorA",
      "get",
      `/contractor-assignments?projectId=${projectA}&limit=1`,
    ).expect(200);
    expect(list.body.pagination.total).toBe(1);
    expect(list.body.data[0].id).toBe(own);
  });

  it("records progress history, prevents regression or cancelled work, and blocks submissions from inactive profiles", async () => {
    const id = await assignment();
    await enterProgress("contractorA", id);
    await call(
      "contractorA",
      "post",
      `/contractor-assignments/${id}/progress`,
      { progress: 20, description: "Regression" },
    ).expect(409);
    await call(
      "contractorB",
      "post",
      `/contractor-assignments/${id}/progress`,
      { progress: 80, description: "Other work" },
    ).expect(404);
    await call(
      "contractorA",
      "post",
      `/contractor-assignments/${id}/progress`,
      { progress: 100, description: "Ready for review" },
    ).expect(201);
    const history = await call(
      "manager",
      "get",
      `/contractor-assignments/${id}/progress`,
    ).expect(200);
    expect(
      history.body.data.map((item: { progress: number }) => item.progress),
    ).toEqual([100, 50]);
    expect((await ContractorAssignment.findById(id).orFail()).status).toBe(
      "in_progress",
    );
    await call("admin", "patch", `/contractor-assignments/${id}`, {
      status: "cancelled",
    }).expect(200);
    await call(
      "contractorA",
      "post",
      `/contractor-assignments/${id}/progress`,
      { progress: 100, description: "Cancelled work" },
    ).expect(409);
    const active = await assignment();
    await enterProgress("contractorA", active);
    await call("admin", "patch", `/contractors/${profileA}/status`, {
      isActive: false,
    }).expect(200);
    try {
      await call(
        "contractorA",
        "post",
        `/contractor-assignments/${active}/progress`,
        { progress: 70, description: "Inactive account" },
      ).expect(409);
      await call(
        "contractorA",
        "post",
        "/invoices",
        invoiceBody(active, 10000),
      ).expect(409);
    } finally {
      await call("admin", "patch", `/contractors/${profileA}/status`, {
        isActive: true,
      }).expect(200);
    }
  });

  it("rejects team removals with active contractor work or unresolved invoices", async () => {
    const id = await assignment();
    const teamMembers = [String(user("manager")), String(user("engineerA"))];
    await call("admin", "patch", `/projects/${projectA}/team`, {
      teamMembers,
    }).expect(409);
    await enterProgress("contractorA", id);
    await call(
      "contractorA",
      "post",
      "/invoices",
      invoiceBody(id, 30000),
    ).expect(201);
    await call("admin", "patch", `/contractor-assignments/${id}`, {
      status: "completed",
    }).expect(200);
    await call("admin", "patch", `/projects/${projectA}/team`, {
      teamMembers,
    }).expect(409);
  });

  it("enforces invoice amounts, duplicate protection, ownership and the common approval path", async () => {
    const id = await assignment();
    await enterProgress("contractorA", id);
    await call("contractorA", "post", "/invoices", invoiceBody(id, 0)).expect(
      400,
    );
    await call(
      "contractorA",
      "post",
      "/invoices",
      invoiceBody(id, 100001),
    ).expect(409);
    const payload = invoiceBody(id, 70000, "MONTH-001");
    const result = await call(
      "contractorA",
      "post",
      "/invoices",
      payload,
    ).expect(201);
    const invoiceId = result.body.data.id as string;
    await call("contractorA", "post", "/invoices", payload).expect(409);
    await call(
      "contractorA",
      "post",
      "/invoices",
      invoiceBody(id, 40000),
    ).expect(409);
    await call("contractorB", "get", `/invoices/${invoiceId}`).expect(404);
    await call("admin", "patch", `/invoices/${invoiceId}`, {
      status: "approved",
    }).expect(404);
    await call("admin", "patch", `/contractor-assignments/${id}`, {
      agreedAmountPaise: 69999,
    }).expect(409);
    const approval = await approvalOf(invoiceId, "contractor_invoice");
    await call(
      "contractorA",
      "post",
      `/approvals/${approval.id}/approve`,
      {},
    ).expect(403);
    await call("manager", "post", `/approvals/${approval.id}/approve`, {
      comment: "Measured quantities verified",
    }).expect(200);
    const invoice = await call(
      "contractorA",
      "get",
      `/invoices/${invoiceId}`,
    ).expect(200);
    expect(invoice.body.data).toMatchObject({
      status: "approved",
      reviewerComment: "Measured quantities verified",
      paidAt: null,
    });
  });

  it("does not exceed agreed cost under concurrent invoices and releases rejected commitments", async () => {
    const id = await assignment();
    await enterProgress("contractorA", id);
    const results = await Promise.all([
      call("contractorA", "post", "/invoices", invoiceBody(id, 70000)),
      call("contractorA", "post", "/invoices", invoiceBody(id, 60000)),
    ]);
    expect(results.map((item) => item.status).sort()).toEqual([201, 409]);
    const records = await ContractorInvoice.find({
      assignmentId: id,
      organizationId: org,
    });
    expect(records).toHaveLength(1);
    const approval = await approvalOf(records[0].id, "contractor_invoice");
    await call("admin", "post", `/approvals/${approval.id}/reject`, {
      comment: "Incorrect measurements",
    }).expect(200);
    await call(
      "contractorA",
      "post",
      "/invoices",
      invoiceBody(id, 100000),
    ).expect(201);
    const outstanding = await ContractorInvoice.find({
      assignmentId: id,
      status: { $ne: "rejected" },
    });
    expect(outstanding.map(({ amountPaise }) => amountPaise)).toEqual([100000]);
  });
});

describe("shared inventory and approval state", () => {
  it("requires scoped unique SKUs, opening movements, and integer stock", async () => {
    const sku = randomUUID();
    const id = await material("admin", sku);
    await call("admin", "post", "/materials", { ...materialInput, sku }).expect(
      409,
    );
    await material("foreignAdmin", sku);
    await call("admin", "post", "/materials", {
      ...materialInput,
      sku: randomUUID(),
      stockQuantity: 0.5,
    }).expect(400);
    await call("admin", "patch", `/materials/${id}`, {
      stockQuantity: 1,
    }).expect(400);
    await call("admin", "patch", `/materials/${id}`, { unit: "piece" }).expect(
      409,
    );
    const ledger = await call(
      "admin",
      "get",
      `/materials/${id}/movements`,
    ).expect(200);
    expect(ledger.body.data).toHaveLength(1);
    expect(ledger.body.data[0]).toMatchObject({
      type: "stock_in",
      stockDelta: 100,
      stockAfter: 100,
    });
  });

  it("audits adjustments, handles idempotency and blocks reserved-stock reductions or unauthorized actions", async () => {
    await submit("engineerA", projectA, 70);
    const body = {
      direction: "in",
      quantity: 15,
      reason: "Delivery",
      operationKey: randomUUID(),
    };
    const path = `/materials/${materialId}/adjustments`;
    await call("admin", "post", path, body).expect(200);
    await call("admin", "post", path, body).expect(200);
    await call("admin", "post", path, {
      direction: "out",
      quantity: 46,
      reason: "Audit count",
    }).expect(409);
    await call("admin", "post", path, {
      direction: "out",
      quantity: 40,
      reason: "Audit count",
    }).expect(200);
    await call("admin", "post", path, {
      direction: "out",
      quantity: -1,
      reason: "Invalid",
    }).expect(400);
    await call("manager", "post", path, body).expect(403);
    await call("admin", "patch", `/materials/${materialId}/status`, {
      isActive: false,
    }).expect(409);
    await call("foreignAdmin", "get", `/materials/${materialId}`).expect(404);
    await call("contractorA", "get", "/materials").expect(403);
    expect(await stock()).toMatchObject({
      stockQuantity: 75,
      reservedQuantity: 70,
    });
    const result = await call(
      "admin",
      "get",
      `/materials/${materialId}/movements?sort=createdAt&order=desc&limit=2`,
    ).expect(200);
    expect(result.body.pagination.total).toBe(4);
    expect(result.body.data[0]).toMatchObject({
      stockDelta: -40,
      stockAfter: 75,
    });
    const engineer = await call(
      "engineerA",
      "get",
      `/materials/${materialId}`,
    ).expect(200);
    expect(engineer.body.data).not.toHaveProperty("unitCostPaise");
  });

  it("reserves once and rejects insufficient, cross-organization and unassigned requests", async () => {
    const payload = reqInput(projectA, 65);
    const first = await call(
      "engineerA",
      "post",
      "/material-requests",
      payload,
    ).expect(201);
    const retry = await call(
      "engineerA",
      "post",
      "/material-requests",
      payload,
    ).expect(200);
    expect(retry.body.data.id).toBe(first.body.data.id);
    await call("engineerA", "post", "/material-requests", {
      ...payload,
      quantity: 61,
    }).expect(409);
    await call(
      "engineerA",
      "post",
      "/material-requests",
      reqInput(projectA, 36),
    ).expect(409);
    await call(
      "engineerA",
      "post",
      "/material-requests",
      reqInput(projectB, 1),
    ).expect(404);
    const foreignMaterial = await material("foreignAdmin");
    await call(
      "engineerA",
      "post",
      "/material-requests",
      reqInput(projectA, 1, randomUUID(), foreignMaterial),
    ).expect(404);
    expect(await stock()).toMatchObject({
      stockQuantity: 100,
      reservedQuantity: 65,
    });
  });

  it("prevents over-allocation when engineers from different projects request the same limited inventory concurrently", async () => {
    const responses = await Promise.all([
      call("engineerA", "post", "/material-requests", reqInput(projectA, 70)),
      call("engineerB", "post", "/material-requests", reqInput(projectB, 60)),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([
      201, 409,
    ]);
    const success = responses.find((response) => response.status === 201)!.body
      .data;
    const current = await stock();
    expect(current.stockQuantity).toBe(100);
    expect(current.reservedQuantity).toBe(success.quantity);
    expect([30, 40]).toContain(
      current.stockQuantity - current.reservedQuantity,
    );
    const requests = await MaterialRequest.find({
      organizationId: org,
      materialId,
    });
    expect(requests.map((item) => item.id)).toEqual([success.id]);
    const movements = await InventoryMovement.find({
      organizationId: org,
      materialId,
      type: "reservation",
    });
    expect(movements.map((item) => String(item.materialRequestId))).toEqual([
      success.id,
    ]);
    const approvals = await Approval.find({
      organizationId: org,
      projectId: { $in: [projectA, projectB] },
      type: "material_request",
    });
    expect(approvals.map((item) => String(item.resourceId))).toEqual([
      success.id,
    ]);
  });

  it("accepts both concurrent reservations when stock fits", async () => {
    const responses = await Promise.all([
      call("engineerA", "post", "/material-requests", reqInput(projectA, 45)),
      call("engineerB", "post", "/material-requests", reqInput(projectB, 55)),
    ]);
    expect(responses.map((item) => item.status)).toEqual([201, 201]);
    expect(await stock()).toMatchObject({
      stockQuantity: 100,
      reservedQuantity: 100,
    });
  });

  it("reserves only once for concurrent requests with the same key", async () => {
    const payload = reqInput(projectA, 70);
    const responses = await Promise.all([
      call("engineerA", "post", "/material-requests", payload),
      call("engineerA", "post", "/material-requests", payload),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([
      200, 201,
    ]);
    expect(responses[0].body.data.id).toBe(responses[1].body.data.id);
    expect(await stock()).toMatchObject({ reservedQuantity: 70 });
    expect(
      await InventoryMovement.countDocuments({
        organizationId: org,
        materialId,
        type: "reservation",
      }),
    ).toBe(1);
  });

  it("rolls back the losing reservation when a key is reused across projects and materials concurrently", async () => {
    const otherMaterial = await material();
    const key = randomUUID();
    const responses = await Promise.all([
      call("admin", "post", "/material-requests", reqInput(projectA, 70, key)),
      call(
        "admin",
        "post",
        "/material-requests",
        reqInput(projectB, 60, key, otherMaterial),
      ),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([
      201, 409,
    ]);
    const winner = responses.find((response) => response.status === 201)?.body
      .data;
    const materials = await Material.find({
      organizationId: org,
      _id: { $in: [materialId, otherMaterial] },
    });
    expect(materials.every((item) => item.stockQuantity === 100)).toBe(true);
    expect(
      materials.find((item) => item.id === winner.materialId)?.reservedQuantity,
    ).toBe(winner.quantity);
    expect(
      materials.find((item) => item.id !== winner.materialId)?.reservedQuantity,
    ).toBe(0);
    expect(
      await MaterialRequest.countDocuments({
        organizationId: org,
        requestedBy: user("admin"),
        idempotencyKey: key,
      }),
    ).toBe(1);
    expect(
      await InventoryMovement.countDocuments({
        organizationId: org,
        materialId: { $in: [materialId, otherMaterial] },
        type: "reservation",
      }),
    ).toBe(1);
    expect(
      await Approval.countDocuments({
        organizationId: org,
        projectId: { $in: [projectA, projectB] },
        type: "material_request",
      }),
    ).toBe(1);
  });

  it("consumes an approved reservation partially and fully while preserving historical unit cost", async () => {
    const id = await submit();
    const path = `/material-requests/${id}/consume`;
    await call("manager", "post", path, { quantity: 10 }).expect(409);
    expect((await decide(id, "approve")).status).toBe(200);
    expect(await stock()).toMatchObject({
      stockQuantity: 100,
      reservedQuantity: 30,
    });
    const part = {
      quantity: 10,
      operationKey: randomUUID(),
      reason: "First issue",
    };
    await call("manager", "post", path, part).expect(200);
    await call("manager", "post", path, part).expect(200);
    await call("manager", "post", path, { quantity: 21 }).expect(409);
    await call("admin", "patch", `/materials/${materialId}`, {
      unitCostPaise: 50000,
    }).expect(200);
    const done = await call("manager", "post", path, { quantity: 20 }).expect(
      200,
    );
    expect(done.body.data).toMatchObject({
      status: "consumed",
      consumedQuantity: 30,
      remainingQuantity: 0,
    });
    expect(await stock()).toMatchObject({
      stockQuantity: 70,
      reservedQuantity: 0,
    });
    const moves = await InventoryMovement.find({
      materialRequestId: id,
      type: "consumption",
    }).sort({ stockAfter: -1 });
    expect(moves.map((entry) => entry.unitCostPaise)).toEqual([37500, 50000]);
    await call("manager", "post", `/material-requests/${id}/cancel`, {}).expect(
      409,
    );
  });

  it("releases stock for rejection, cancellation and unused approved quantities without double release", async () => {
    const reject = await submit();
    expect((await decide(reject, "reject")).status).toBe(200);
    const pending = await submit();
    await call(
      "engineerB",
      "post",
      `/material-requests/${pending}/cancel`,
      {},
    ).expect(404);
    await call(
      "engineerA",
      "post",
      `/material-requests/${pending}/cancel`,
      {},
    ).expect(200);
    expect((await approvalOf(pending)).status).toBe("cancelled");
    const approved = await submit();
    expect((await decide(approved, "approve")).status).toBe(200);
    await call("manager", "post", `/material-requests/${approved}/consume`, {
      quantity: 10,
    }).expect(200);
    const path = `/material-requests/${approved}/release`;
    const result = await call("manager", "post", path, {
      reason: "Unused after inspection",
    }).expect(200);
    expect(result.body.data).toMatchObject({
      releasedQuantity: 20,
      consumedQuantity: 10,
      status: "released",
    });
    await call("manager", "post", path, { reason: "Repeated" }).expect(409);
    expect((await approvalOf(approved)).status).toBe("approved");
    expect(await stock()).toMatchObject({
      stockQuantity: 90,
      reservedQuantity: 0,
    });
    expect(
      await InventoryMovement.countDocuments({
        materialId,
        type: "reservation_release",
      }),
    ).toBe(3);
  });

  it("checks approval scope, self-approval, comments and concurrent decisions", async () => {
    const id = await submit();
    const approval = await approvalOf(id);
    const path = `/approvals/${approval.id}`;
    await call("engineerA", "post", path + "/approve", {}).expect(403);
    await call("contractorA", "post", path + "/approve", {}).expect(403);
    await call("foreignAdmin", "post", path + "/approve", {}).expect(404);
    await call("manager", "post", path + "/reject", { comment: "   " }).expect(
      400,
    );
    const other = await submit("engineerB", projectB, 1);
    expect((await decide(other, "approve", "manager")).status).toBe(404);
    const self = await submit("admin", projectA, 1);
    expect((await decide(self, "approve")).status).toBe(403);
    const decisions = await Promise.all([
      call("manager", "post", path + "/approve", {
        comment: "Approve measured work",
      }),
      call("admin", "post", path + "/reject", {
        comment: "Inspect quantity first",
      }),
    ]);
    expect(decisions.map((item) => item.status).sort()).toEqual([200, 409]);
    const final = await approvalOf(id);
    expect(final.history).toHaveLength(2);
    expect(final.history[1]).toMatchObject({
      previousStatus: "pending",
      newStatus: final.status,
      comment: final.reviewerComment,
    });
    expect(final.reviewedAt).toBeTruthy();
    expect((await stock()).reservedQuantity).toBe(
      final.status === "approved" ? 32 : 2,
    );
    expect(
      await InventoryMovement.countDocuments({
        materialRequestId: id,
        type: "reservation_release",
      }),
    ).toBe(final.status === "rejected" ? 1 : 0);
    await call("admin", "post", path + "/approve", {}).expect(409);
  });

  it("rolls back the decision and movement when a reservation side effect fails", async () => {
    const id = await submit();
    await Material.updateOne({ _id: materialId }, { reservedQuantity: 0 });
    expect((await decide(id, "reject")).status).toBe(409);
    expect((await approvalOf(id)).status).toBe("pending");
    expect((await approvalOf(id)).history).toHaveLength(1);
    expect((await MaterialRequest.findById(id).orFail()).status).toBe(
      "pending_approval",
    );
    expect(
      await InventoryMovement.countDocuments({
        materialRequestId: id,
        type: "reservation_release",
      }),
    ).toBe(0);
  });

  it("authorizes lists before counting, sorting and pagination", async () => {
    const purpose = "Scope " + randomUUID();
    const first = await call("engineerA", "post", "/material-requests", {
      ...reqInput(projectA, 30),
      purpose,
    }).expect(201);
    await call("engineerB", "post", "/material-requests", {
      ...reqInput(projectB, 10),
      purpose,
    }).expect(201);
    const result = await call(
      "manager",
      "get",
      "/material-requests?search=" +
        encodeURIComponent(purpose) +
        "&limit=1&sort=quantity&order=desc",
    ).expect(200);
    expect(result.body.data[0].id).toBe(first.body.data.id);
    expect(result.body.pagination.total).toBe(1);
    const approvals = await call(
      "engineerA",
      "get",
      "/approvals?status=pending",
    ).expect(200);
    expect(
      approvals.body.data.every(
        (item: { requestedBy: string }) =>
          item.requestedBy === String(user("engineerA")),
      ),
    ).toBe(true);
    await call(
      "manager",
      "get",
      `/material-requests?projectId=${projectB}`,
    ).expect(404);
  });
});

describe("milestone approval cycles", () => {
  it("records rejection, allows correction and resubmission, and completes only through approval", async () => {
    const phase = await Phase.create({
      organizationId: org,
      projectId: projectA,
      name: "Concrete",
      ...details,
      endDate: details.expectedCompletionDate,
      order: 1,
    });
    const milestone = await Milestone.create({
      organizationId: org,
      projectId: projectA,
      phaseId: phase._id,
      title: "Inspection",
      dueDate: "2031-04-01",
    });
    const id = milestone.id as string;
    await call("engineerA", "post", `/milestones/${id}/submit`, {}).expect(200);
    const rejected = await approvalOf(id, "milestone");
    await call("manager", "post", `/approvals/${rejected.id}/reject`, {
      comment: "Repeat inspection",
    }).expect(200);
    await call("manager", "patch", `/milestones/${id}`, {
      status: "completed",
    }).expect(400);
    await call("manager", "patch", `/milestones/${id}`, {
      description: "Recorded reinspection",
    }).expect(200);
    await call("engineerA", "post", `/milestones/${id}/submit`, {}).expect(200);
    const second = await Approval.findOne({
      resourceId: id,
      status: "pending",
    }).orFail();
    expect(second.id).not.toBe(rejected.id);
    await call("admin", "post", `/approvals/${second.id}/approve`, {}).expect(
      200,
    );
    const final = await Milestone.findById(id).orFail();
    expect(final.status).toBe("completed");
    expect(final.completedAt).toBeInstanceOf(Date);
    expect(
      (await Approval.findById(rejected.id).orFail()).reviewerComment,
    ).toBe("Repeat inspection");
  });

  it("reconciles a legacy pending milestone once without changing its status", async () => {
    const phase = await Phase.create({
      organizationId: org,
      projectId: projectA,
      name: "Legacy",
      ...details,
      endDate: details.expectedCompletionDate,
      order: 1,
    });
    const milestone = await Milestone.create({
      organizationId: org,
      projectId: projectA,
      phaseId: phase._id,
      title: "Legacy inspection",
      dueDate: "2031-04-01",
      status: "pending_approval",
      submittedBy: user("engineerA"),
      submittedAt: new Date("2031-01-02"),
    });
    await reconcileMilestoneApprovals();
    await reconcileMilestoneApprovals();
    const approvals = await Approval.find({ resourceId: milestone._id });
    expect(approvals).toHaveLength(1);
    expect(approvals[0]).toMatchObject({
      status: "pending",
      requestedAt: milestone.submittedAt,
    });
    expect((await Milestone.findById(milestone._id).orFail()).status).toBe(
      "pending_approval",
    );
  });
});

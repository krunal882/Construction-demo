import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { join, resolve } from "node:path";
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
import { ContractorInvoice } from "../src/models/contractor-invoice.model";
import { Document } from "../src/models/document.model";
import { Material } from "../src/models/material.model";
import { Notification } from "../src/models/notification.model";
import { Organization } from "../src/models/organization.model";
import { Project } from "../src/models/project.model";
import { Task } from "../src/models/task.model";
import { User } from "../src/models/user.model";
import { checkDeadlines } from "../src/services/notification.service";
import { attachRealtime } from "../src/services/realtime.service";
import { UserRole } from "../src/types/auth";
import { startTestDatabase } from "./test-database";

const env: Environment = {
  NODE_ENV: "test",
  PORT: 4011,
  MONGODB_URI: "",
  JWT_SECRET: "test-" + randomUUID(),
  JWT_EXPIRES_IN_SECONDS: 3600,
  FRONTEND_ORIGIN: "http://localhost:5173",
  MAX_UPLOAD_SIZE: 2048,
};
const roles = {
  admin: UserRole.ORGANIZATION_ADMIN,
  manager: UserRole.PROJECT_MANAGER,
  engineer: UserRole.SITE_ENGINEER,
  outside: UserRole.PROJECT_MANAGER,
  foreign: UserRole.ORGANIZATION_ADMIN,
  contractor: UserRole.CONTRACTOR,
  other: UserRole.CONTRACTOR,
};
type Actor = keyof typeof roles;
type LiveEvent = { type: string; id?: string; version?: number };
const users = new Map<Actor, Types.ObjectId>();
const user = (actor: Actor) => users.get(actor)!;
const members: Actor[] = ["manager", "engineer", "contractor", "other"];
let org: Types.ObjectId;
let otherOrg: Types.ObjectId;
let project: Types.ObjectId;
let otherProject: Types.ObjectId;
let profile: Types.ObjectId;
let otherProfile: Types.ObjectId;
let closeDatabase: Awaited<ReturnType<typeof startTestDatabase>>;
let realtime: ReturnType<typeof attachRealtime>;
let base: string;
const sockets: Socket[] = [];

function cookie(actor: Actor, expiresIn = 3600) {
  return (
    "sitetrack_session=" +
    jwt.sign({}, env.JWT_SECRET, {
      subject: String(user(actor)),
      issuer: "sitetrack",
      algorithm: "HS256",
      expiresIn,
    })
  );
}

function call(
  actor: Actor,
  method: "get" | "post" | "patch" | "delete",
  path: string,
) {
  const client = request(base);
  return client[method]("/api" + path)
    .set("Origin", env.FRONTEND_ORIGIN)
    .set("Cookie", cookie(actor));
}
function socketClient(
  session?: string,
  origin = env.FRONTEND_ORIGIN,
  auth?: object,
) {
  const socket = io(base, {
    path: "/api/socket.io",
    transports: ["websocket"],
    autoConnect: false,
    reconnectionDelay: 40,
    timeout: 800,
    extraHeaders: { Origin: origin, ...(session ? { Cookie: session } : {}) },
    auth,
  });
  sockets.push(socket);
  return socket;
}
function nextSocket(socket: Socket, event: string) {
  return new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => {
      socket.off(event, done);
      reject(new Error("Socket did not emit " + event));
    }, 2200);
    function done() {
      clearTimeout(timeout);
      resolve();
    }
    socket.once(event, done);
  });
}
async function connect(actor: Actor, token = cookie(actor), auth?: object) {
  const socket = socketClient(token, env.FRONTEND_ORIGIN, auth);
  const events: LiveEvent[] = [];
  socket.on("change", (event: LiveEvent) => events.push(event));
  const connected = nextSocket(socket, "connect");
  socket.connect();
  await connected;
  return { socket, events };
}
async function rejectSocket(session?: string, origin?: string) {
  const socket = socketClient(session, origin);
  const rejected = nextSocket(socket, "connect_error");
  socket.connect();
  await rejected;
  expect(socket.connected).toBe(false);
  socket.disconnect();
}
async function saw(events: LiveEvent[], type: string, id?: string) {
  await vi.waitFor(
    () =>
      expect(
        events.some((event) => event.type === type && (!id || event.id === id)),
      ).toBe(true),
    { timeout: 1800 },
  );
}

async function task(
  assignees: Actor[] = [],
  dueDate = "2031-02-05",
  projectId = project,
) {
  const result = await call("manager", "post", "/tasks")
    .send({
      projectId,
      title: "Inspect fabricated stair assembly",
      dueDate,
      assigneeIds: assignees.map(user),
    })
    .expect(201);
  return result.body.data as { id: string; version: number };
}

const pdf = Buffer.from(
  "%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n",
);
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6gMwAAAAASUVORK5CYII=",
  "base64",
);
function upload(
  actor: Actor,
  options: {
    name?: string;
    data?: Buffer;
    mime?: string;
    projectId?: Types.ObjectId;
    category?: string;
    resourceType?: string;
    resourceId?: string;
  } = {},
) {
  const form = call(actor, "post", "/documents")
    .field("projectId", String(options.projectId ?? project))
    .field("title", "Fictional inspection record")
    .field("category", options.category ?? "project_document");
  if (options.resourceType) form.field("resourceType", options.resourceType);
  if (options.resourceId) form.field("resourceId", options.resourceId);
  return form.attach("file", options.data ?? pdf, {
    filename: options.name ?? "inspection.pdf",
    contentType: options.mime ?? "application/pdf",
  });
}

beforeAll(async () => {
  closeDatabase = await startTestDatabase();
  const cache = resolve("../.cache");
  await mkdir(cache, { recursive: true });
  env.UPLOAD_DIR = await mkdtemp(join(cache, "test-collaboration-"));
  const server = createServer(createApp(env));
  realtime = attachRealtime(server, env);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("Test HTTP listener unavailable");
  base = "http://127.0.0.1:" + address.port;
  org = (
    await Organization.create({
      name: "North Test",
      slug: "north-test",
      email: "north@example.com",
      phone: "555-0101",
      address: "1 North Way",
    })
  )._id;
  otherOrg = (
    await Organization.create({
      name: "South Test",
      slug: "south-test",
      email: "south@example.com",
      phone: "555-0102",
      address: "2 South Way",
    })
  )._id;
  for (const [name, role] of Object.entries(roles) as [Actor, UserRole][]) {
    const created = await User.create({
      name,
      role,
      password: "CollaborationPassword123",
      email: name + "@example.com",
      organizationId: name === "foreign" ? otherOrg : org,
    });
    users.set(name, created._id);
  }
  async function contractor(actor: "contractor" | "other") {
    return Contractor.create({
      organizationId: org,
      userId: user(actor),
      companyName: actor + " Works",
      contactPerson: actor,
      email: actor + "@example.com",
      specialization: "Fabrication",
      createdBy: user("admin"),
    });
  }
  profile = (await contractor("contractor"))._id;
  otherProfile = (await contractor("other"))._id;
});

beforeEach(async () => {
  await Task.deleteMany({ organizationId: org });
  await Notification.deleteMany({ organizationId: org });
  await ActivityLog.deleteMany({ organizationId: org });
  await User.updateMany({ organizationId: org }, { isActive: true });
  await Organization.updateOne({ _id: org }, { isActive: true });
  const fields = {
    organizationId: org,
    createdBy: user("admin"),
    startDate: new Date("2031-01-01"),
    expectedCompletionDate: new Date("2031-06-30"),
    location: "North yard",
    budget: 100000,
  };
  project = (
    await Project.create({
      ...fields,
      name: "Foundry access",
      teamMembers: members.map(user),
    })
  )._id;
  otherProject = (
    await Project.create({
      ...fields,
      name: "Annex work",
      teamMembers: [user("manager")],
    })
  )._id;
});
afterEach(() => {
  for (const socket of sockets.splice(0)) socket.disconnect();
});
afterAll(async () => {
  await realtime?.close();
  await closeDatabase?.();
  if (env.UPLOAD_DIR) {
    const directory = resolve(env.UPLOAD_DIR);
    if (
      !directory.startsWith(
        resolve("../.cache") + "\\" + "test-collaboration-",
      ) &&
      !directory.startsWith(resolve("../.cache") + "/test-collaboration-")
    )
      throw new Error("Unexpected test upload directory");
    await rm(directory, { recursive: true, force: true });
  }
});

describe("authenticated Socket.IO collaboration", () => {
  it("accepts the session cookie and rejects missing, invalid, expired and foreign-origin handshakes", async () => {
    const valid = await connect("engineer");
    expect(valid.socket.connected).toBe(true);
    const login = await request(base)
      .post("/api/auth/login")
      .set("Origin", env.FRONTEND_ORIGIN)
      .send({
        email: "engineer@example.com",
        password: "CollaborationPassword123",
      })
      .expect(200);
    const [session, ...options] = String(login.headers["set-cookie"][0]).split(
      "; ",
    );
    const path = "/api/socket.io";
    const cookiePath = options
      .find((option) => option.startsWith("Path="))
      ?.slice(5);
    expect(cookiePath && path.startsWith(cookiePath + "/")).toBe(true);
    const polling = io(base, {
      path,
      transports: ["polling"],
      autoConnect: false,
      extraHeaders: { Cookie: session, "Sec-Fetch-Site": "same-origin" },
    });
    sockets.push(polling);
    const connected = nextSocket(polling, "connect");
    polling.connect();
    await connected;
    expect(polling.connected).toBe(true);
    await rejectSocket();
    await rejectSocket("sitetrack_session=invalid");
    await rejectSocket(cookie("engineer", -1));
    await rejectSocket(cookie("engineer"), "https://untrusted.example");
    await User.updateOne(
      { _id: user("engineer"), organizationId: org },
      { isActive: false },
    );
    await rejectSocket(cookie("engineer"));
    await Organization.updateOne({ _id: org }, { isActive: false });
    await rejectSocket(cookie("manager"));
  });

  it("delivers only authorized task changes and comments after commit and ignores spoofed identity", async () => {
    const [manager, engineer, assigned, unrelated, foreign, outside] =
      await Promise.all([
        connect("manager"),
        connect("engineer"),
        connect("contractor"),
        connect("other"),
        connect("foreign", cookie("foreign"), {
          userId: user("manager"),
          organizationId: org,
        }),
        connect("outside"),
      ]);
    foreign.socket.emit("join", { projectId: String(project) });
    const created = await task(["contractor"]);
    await Promise.all(
      [manager, engineer, assigned].map((client) =>
        saw(client.events, "task:created", created.id),
      ),
    );
    expect(
      await Task.exists({ _id: created.id, organizationId: org }),
    ).toBeTruthy();
    await call("manager", "patch", "/tasks/" + created.id + "/status")
      .send({ version: 1, status: "in_progress" })
      .expect(200);
    await call("engineer", "post", "/tasks/" + created.id + "/comments")
      .send({ content: "Measure the upper landing." })
      .expect(201);
    for (const client of [manager, engineer, assigned]) {
      await saw(client.events, "task:updated", created.id);
      await saw(client.events, "task:comment-created", created.id);
    }
    await call("manager", "patch", "/tasks/" + created.id + "/status")
      .send({ version: 1, status: "done" })
      .expect(409);
    for (const client of [unrelated, foreign, outside]) {
      expect(
        client.events.filter((event) => event.type.startsWith("task:")),
      ).toEqual([]);
    }
    expect(
      manager.events.filter((event) => event.type === "task:updated"),
    ).toHaveLength(1);
    expect(
      await ActivityLog.countDocuments({
        resourceId: created.id,
        action: "task.status_changed",
      }),
    ).toBe(1);
  });

  it("invalidates former assignees safely and rechecks removed, inactive and expired sessions", async () => {
    const [engineer, assigned, manager] = await Promise.all([
      connect("engineer"),
      connect("contractor"),
      connect("manager"),
    ]);
    const created = await task(["contractor"]);
    await saw(assigned.events, "task:created", created.id);
    await call("manager", "patch", "/tasks/" + created.id)
      .send({ version: 1, assigneeIds: [] })
      .expect(200);
    await saw(assigned.events, "access");
    await call("admin", "patch", "/projects/" + project + "/team")
      .send({
        teamMembers: members.filter((actor) => actor !== "engineer").map(user),
      })
      .expect(200);
    await saw(engineer.events, "access");
    const disconnect = nextSocket(manager.socket, "disconnect");
    await User.updateOne(
      { _id: user("manager"), organizationId: org },
      { isActive: false },
    );
    await call("admin", "patch", "/tasks/" + created.id + "/status")
      .send({ version: 2, status: "done" })
      .expect(200);
    await disconnect;
    const expires = await connect("outside", cookie("outside", 2));
    await nextSocket(expires.socket, "disconnect");
    expect(expires.socket.connected).toBe(false);
    expect(
      assigned.events.filter((event) => event.type === "task:updated"),
    ).toEqual([]);
    expect(
      engineer.events
        .filter((event) => event.type === "task:updated")
        .map((event) => event.version),
    ).not.toContain(3);
  });

  it("reauthenticates on reconnect and resumes synchronization", async () => {
    const receiver = await connect("engineer");
    const created = await task();
    await saw(receiver.events, "task:created", created.id);
    const reconnect = nextSocket(receiver.socket, "connect");
    receiver.socket.io.engine.close();
    await reconnect;
    await call("manager", "patch", "/tasks/" + created.id + "/status")
      .send({ version: 1, status: "done" })
      .expect(200);
    await saw(receiver.events, "task:updated", created.id);
  });
});

describe("private project documents", () => {
  it("serves validated PDFs and images as attachments and omits storage metadata", async () => {
    const created = await upload("engineer").expect(201);
    const id = created.body.data.id;
    expect(created.body.data).not.toHaveProperty("storedName");
    expect(JSON.stringify(created.body)).not.toContain(env.UPLOAD_DIR);
    await call("manager", "get", "/documents/" + id + "/download")
      .expect("Content-Type", /application\/pdf/)
      .expect("Content-Disposition", /attachment.*inspection\.pdf/)
      .expect("X-Content-Type-Options", "nosniff")
      .expect(200);
    await upload("engineer", {
      category: "site_photo",
      data: png,
      name: "wall.png",
      mime: "image/png",
    }).expect(201);
    const listed = await call("manager", "get", "/documents")
      .query({ projectId: String(project), search: "wall" })
      .expect(200);
    expect(listed.body.pagination.total).toBe(1);
    const foreign = await call("foreign", "get", "/documents").expect(200);
    expect(foreign.body.pagination.total).toBe(0);
    await call("foreign", "get", "/documents/" + id + "/download").expect(404);
    await call("outside", "delete", "/documents/" + id).expect(404);
    await call("engineer", "delete", "/documents/" + id).expect(200);
    await call("manager", "get", "/documents/" + id + "/download").expect(404);
  });

  it("rejects unsupported, mismatched and oversized files and removes failed uploads", async () => {
    const before = await readdir(env.UPLOAD_DIR!);
    await upload("engineer", {
      data: Buffer.from("<svg/>"),
      name: "sheet.svg",
      mime: "image/svg+xml",
    }).expect(415);
    await upload("engineer", { data: png }).expect(415);
    await upload("engineer", {
      data: Buffer.from("%PDF-1.4 incomplete"),
    }).expect(415);
    await upload("engineer", { data: Buffer.alloc(2049) }).expect(413);
    await upload("outside").expect(404);
    await upload("contractor").expect(403);
    const created = await task([], undefined, otherProject);
    await upload("manager", {
      category: "task_attachment",
      resourceType: "task",
      resourceId: created.id,
    }).expect(404);
    expect(await readdir(env.UPLOAD_DIR!)).toEqual(before);
    const suspicious = await upload("manager", {
      name: "..\\..\\<unsafe>.pdf",
    }).expect(201);
    expect(suspicious.body.data.originalName).toMatch(/^[\w.-]+\.pdf$/);
  });

  it("restricts task and invoice associations and protects approved files", async () => {
    const created = await task(["contractor"]);
    const attachment = await upload("contractor", {
      category: "task_attachment",
      resourceType: "task",
      resourceId: created.id,
    }).expect(201);
    const path = "/documents/" + attachment.body.data.id + "/download";
    await call("contractor", "get", path).expect(200);
    await call("other", "get", path).expect(404);
    await upload("other", {
      category: "task_attachment",
      resourceType: "task",
      resourceId: created.id,
    }).expect(404);
    const invoice = await ContractorInvoice.create({
      organizationId: org,
      projectId: project,
      contractorId: profile,
      assignmentId: new Types.ObjectId(),
      submittedBy: user("contractor"),
      invoiceNumber: randomUUID(),
      amountPaise: 4500,
    });
    const invoiceArgs = {
      category: "invoice",
      resourceType: "invoice",
      resourceId: invoice.id,
    };
    const invoiceFile = (await upload("contractor", invoiceArgs).expect(201))
      .body.data.id;
    await upload("other", invoiceArgs).expect(404);
    await upload("engineer", invoiceArgs).expect(403);
    await call(
      "other",
      "get",
      "/documents/" + invoiceFile + "/download",
    ).expect(404);
    await call(
      "engineer",
      "get",
      "/documents/" + invoiceFile + "/download",
    ).expect(404);
    await call(
      "manager",
      "get",
      "/documents/" + invoiceFile + "/download",
    ).expect(200);
    await ContractorInvoice.updateOne(
      { _id: invoice._id, organizationId: org },
      { status: "approved" },
    );
    await upload("contractor", invoiceArgs).expect(409);
    await call("contractor", "delete", "/documents/" + invoiceFile).expect(403);
    await call("manager", "delete", "/documents/" + invoiceFile).expect(403);
    await call("manager", "patch", "/tasks/" + created.id)
      .send({ version: 1, assigneeIds: [] })
      .expect(200);
    await call("contractor", "get", path).expect(404);
    await call("manager", "delete", "/tasks/" + created.id)
      .query({ version: 2 })
      .expect(200);
    expect(
      await Document.exists({
        _id: attachment.body.data.id,
        organizationId: org,
      }),
    ).toBeNull();
    expect(otherProfile).not.toEqual(profile);
  });
});

describe("persistent notifications and activity", () => {
  it("notifies new assignees once and scopes unread counts and read operations", async () => {
    const created = await task(["engineer", "contractor"]);
    await call("manager", "patch", "/tasks/" + created.id)
      .send({ version: 1, title: "Updated site measurement" })
      .expect(200);
    const notices = await call("engineer", "get", "/notifications")
      .query({ unread: true })
      .expect(200);
    expect(notices.body.data).toHaveLength(1);
    const notice = notices.body.data[0];
    expect(notice.href).toContain(created.id);
    const count = await call(
      "engineer",
      "get",
      "/notifications/unread-count",
    ).expect(200);
    expect(count.body.data.count).toBe(1);
    await call(
      "contractor",
      "patch",
      "/notifications/" + notice.id + "/read",
    ).expect(404);
    await call(
      "engineer",
      "patch",
      "/notifications/" + notice.id + "/read",
    ).expect(200);
    const readAt = (await Notification.findById(notice.id).orFail()).readAt;
    await call(
      "engineer",
      "patch",
      "/notifications/" + notice.id + "/read",
    ).expect(200);
    expect((await Notification.findById(notice.id).orFail()).readAt).toEqual(
      readAt,
    );
    await call("engineer", "patch", "/notifications/read-all").expect(200);
    expect(
      (await call("engineer", "get", "/notifications/unread-count").expect(200))
        .body.data.count,
    ).toBe(0);
    expect(
      (
        await call("contractor", "get", "/notifications/unread-count").expect(
          200,
        )
      ).body.data.count,
    ).toBe(1);
  });

  it("deduplicates concurrent reminders and emits a separate overdue reminder", async () => {
    const created = await task(["engineer"], "2031-02-05");
    const soon = new Date("2031-02-04T12:00:00Z");
    await Promise.all([checkDeadlines(soon), checkDeadlines(soon)]);
    await checkDeadlines(soon);
    await checkDeadlines(new Date("2031-02-06T00:00:00Z"));
    const rows = await Notification.find({
      organizationId: org,
      userId: user("engineer"),
      resourceId: created.id,
    }).distinct("type");
    expect(rows.sort()).toEqual([
      "task_assignment",
      "task_due_soon",
      "task_overdue",
    ]);
    expect(await Notification.countDocuments({ resourceId: created.id })).toBe(
      3,
    );
  });

  it("audits inventory once on replay, excludes rollbacks and notifies the approval requester", async () => {
    const receiver = await connect("manager");
    const material = await Material.create({
      organizationId: org,
      createdBy: user("admin"),
      sku: randomUUID(),
      name: "Fictional conduit",
      category: "Electrical",
      unit: "length",
      stockQuantity: 100,
      unitCostPaise: 100,
      reorderLevel: 1,
    });
    const input = {
      projectId: String(project),
      materialId: material.id,
      quantity: 75,
      idempotencyKey: randomUUID(),
      purpose: "Conduit for access lighting",
      requiredDate: "2031-02-05",
    };
    const created = await call("engineer", "post", "/material-requests")
      .send(input)
      .expect(201);
    await call("engineer", "post", "/material-requests")
      .send(input)
      .expect(200);
    await call("engineer", "post", "/material-requests")
      .send({ ...input, idempotencyKey: randomUUID() })
      .expect(409);
    const approval = await Approval.findOne({
      organizationId: org,
      resourceId: created.body.data.id,
    }).orFail();
    expect(
      await Notification.countDocuments({
        resourceId: approval._id,
        type: "approval_review",
      }),
    ).toBe(2);
    expect(
      await ActivityLog.countDocuments({
        projectId: project,
        action: "material_request.reserved",
      }),
    ).toBe(1);
    await call("manager", "post", "/approvals/" + approval.id + "/approve")
      .send({ comment: "Layout checked" })
      .expect(200);
    expect(
      await Notification.countDocuments({
        userId: user("engineer"),
        resourceId: approval._id,
        type: "approval_decision",
      }),
    ).toBe(1);
    await vi.waitFor(() =>
      expect(
        receiver.events.filter((event) => event.type === "approval"),
      ).toHaveLength(2),
    );
    const activity = await call("manager", "get", "/activity-logs")
      .query({ projectId: String(project) })
      .expect(200);
    const audit = activity.body.data.find(
      (row: { action: string }) => row.action === "material_request.approved",
    );
    expect(audit).toMatchObject({
      actorId: String(user("manager")),
      resourceId: created.body.data.id,
      action: "material_request.approved",
    });
    expect(Date.parse(audit.createdAt)).not.toBeNaN();
    expect(JSON.stringify(activity.body)).not.toMatch(
      /unitCost|password|reviewerComment|sitetrack_session/i,
    );
    await call("foreign", "get", "/activity-logs")
      .query({ projectId: String(project) })
      .expect(404);
    await call("outside", "get", "/activity-logs")
      .query({ projectId: String(project) })
      .expect(404);
    await call("contractor", "get", "/activity-logs").expect(403);
    await call("manager", "delete", "/activity-logs/" + audit.id).expect(404);
  });
  it("rolls back the inventory write when transactional audit persistence fails", async () => {
    const material = await Material.create({
      organizationId: org,
      createdBy: user("admin"),
      sku: randomUUID(),
      name: "Fictional test stock",
      category: "Electrical",
      unit: "length",
      stockQuantity: 100,
      unitCostPaise: 100,
      reorderLevel: 1,
    });
    const requestBody = {
      projectId: String(project),
      materialId: material.id,
      quantity: 30,
      idempotencyKey: randomUUID(),
      purpose: "Test audit rollback",
      requiredDate: "2031-02-05",
    };
    const fail = vi
      .spyOn(ActivityLog.prototype, "save")
      .mockRejectedValueOnce(new Error("Test audit write failure"));
    try {
      await call("engineer", "post", "/material-requests")
        .send(requestBody)
        .expect(500);
      expect(
        (await Material.findById(material.id).orFail()).reservedQuantity,
      ).toBe(0);
      expect(
        await Approval.countDocuments({
          organizationId: org,
          projectId: project,
        }),
      ).toBe(0);
      expect(
        await Notification.countDocuments({
          organizationId: org,
          projectId: project,
        }),
      ).toBe(0);
      expect(
        await ActivityLog.countDocuments({
          organizationId: org,
          projectId: project,
        }),
      ).toBe(0);
    } finally {
      fail.mockRestore();
    }
  });
});

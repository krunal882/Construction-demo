import { randomBytes } from "node:crypto";
import { Types } from "mongoose";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { Milestone } from "../src/models/milestone.model";
import { Organization } from "../src/models/organization.model";
import { Project } from "../src/models/project.model";
import { Task } from "../src/models/task.model";
import { User } from "../src/models/user.model";
import { UserRole } from "../src/types/auth";
import { startTestDatabase } from "./test-database";

const password = "Test" + randomBytes(16).toString("hex");
const origin = "http://localhost:5173";
const app = createApp({
  NODE_ENV: "test",
  PORT: 4000,
  MONGODB_URI: "",
  FRONTEND_ORIGIN: origin,
  JWT_SECRET: randomBytes(32).toString("hex"),
  JWT_EXPIRES_IN_SECONDS: 3600,
});
const roles = {
  global: UserRole.SUPER_ADMIN,
  admin: UserRole.ORGANIZATION_ADMIN,
  manager: UserRole.PROJECT_MANAGER,
  engineer: UserRole.SITE_ENGINEER,
  contractor: UserRole.CONTRACTOR,
  other: UserRole.SITE_ENGINEER,
  otherAdmin: UserRole.ORGANIZATION_ADMIN,
} as const;
type Actor = keyof typeof roles;
const cookies = new Map<Actor, string>();
const users = new Map<Actor, Types.ObjectId>();
const person = (actor: Actor) => users.get(actor)!.toString();
let close: (() => Promise<void>) | undefined;
let tenant: Types.ObjectId;
let otherTenant: Types.ObjectId;
let inactive: Types.ObjectId;
let assigned: string;
let unassigned: string;
let foreign: string;

const projectInput = {
  name: "Civic workshop",
  location: "South site",
  startDate: "2030-01-01",
  expectedCompletionDate: "2030-06-01",
  budget: 82500000,
};
const phaseInput = {
  name: "Foundation",
  startDate: "2030-01-01",
  endDate: "2030-02-01",
};
const taskInput = { title: "Prepare formwork", dueDate: "2030-02-01" };

function call(
  actor: Actor,
  method: "get" | "post" | "patch" | "delete",
  path: string,
  body?: object,
) {
  const client = request(app);
  const test = client[method](`/api${path}`)
    .set("Origin", origin)
    .set("Cookie", cookies.get(actor)!);
  return body ? test.send(body) : test;
}

async function newTask(fields: object = {}, projectId = assigned) {
  const response = await call("admin", "post", "/tasks", {
    ...taskInput,
    projectId,
    ...fields,
  }).expect(201);
  return response.body.data as { id: string; version: number };
}
async function phase(projectId = assigned) {
  const response = await call(
    "manager",
    "post",
    `/projects/${projectId}/phases`,
    phaseInput,
  ).expect(201);
  return response.body.data._id as string;
}
const update = (id: string, version: number, changes: object) =>
  call("admin", "patch", `/tasks/${id}`, { version, ...changes });
const changeStatus = (id: string, version: number, status: string) =>
  call("admin", "patch", `/tasks/${id}/status`, { version, status });

beforeAll(async () => {
  close = await startTestDatabase();
  const org = {
    name: "Transit builders",
    email: "office@example.com",
    phone: "555-0100",
    address: "Test lane",
  };
  tenant = (await Organization.create({ ...org, slug: "work-tenant" }))._id;
  otherTenant = (await Organization.create({ ...org, slug: "work-other" }))._id;
  for (const [name, role] of Object.entries(roles) as [Actor, UserRole][]) {
    const email = `${name.toLowerCase()}@example.com`;
    const organizationId =
      name === "global"
        ? null
        : name === "other" || name === "otherAdmin"
          ? otherTenant
          : tenant;
    const user = await User.create({
      name,
      email,
      password,
      role,
      organizationId,
    });
    users.set(name, user._id);
    const login = await request(app)
      .post("/api/auth/login")
      .set("Origin", origin)
      .send({ email, password })
      .expect(200);
    cookies.set(
      name,
      (login.headers["set-cookie"] as unknown as string[])[0].split(";")[0],
    );
  }
  inactive = (
    await User.create({
      name: "Inactive",
      email: "inactive@example.com",
      password,
      organizationId: tenant,
      role: UserRole.SITE_ENGINEER,
      isActive: false,
    })
  )._id;
});
afterAll(async () => {
  await close?.();
});

beforeEach(async () => {
  async function fixture(
    organizationId: Types.ObjectId,
    name: string,
    teamMembers: string[] = [],
  ) {
    return (
      await Project.create({
        ...projectInput,
        name,
        organizationId,
        teamMembers,
        createdBy: person(
          organizationId.equals(tenant) ? "admin" : "otherAdmin",
        ),
      })
    ).id as string;
  }
  assigned = await fixture(tenant, "Alpha assigned", [
    person("manager"),
    person("engineer"),
    person("contractor"),
  ]);
  unassigned = await fixture(tenant, "Bravo unassigned");
  foreign = await fixture(otherTenant, "Zulu foreign", [person("other")]);
});

describe("project access and team assignments", () => {
  it("lets an Organization Admin create a scoped project with zero progress", async () => {
    const result = await call("admin", "post", "/projects", {
      ...projectInput,
      teamMembers: [person("manager")],
    }).expect(201);
    expect(result.body.data).toMatchObject({
      organizationId: String(tenant),
      budget: projectInput.budget,
      progress: 0,
    });
    expect(await Project.findById(result.body.data.id)).toMatchObject({
      teamMembers: [users.get("manager")],
    });
  });

  it("rejects invalid dates, negative or decimal budget and injected scope", async () => {
    await call("admin", "post", "/projects", {
      ...projectInput,
      expectedCompletionDate: "2029-01-01",
    }).expect(400);
    await call("admin", "post", "/projects", {
      ...projectInput,
      budget: -1,
    }).expect(400);
    await call("admin", "post", "/projects", {
      ...projectInput,
      budget: 1.5,
    }).expect(400);
    await call("admin", "post", "/projects", {
      ...projectInput,
      organizationId: String(otherTenant),
    }).expect(400);
  });

  it("rejects cross-organization project reads and writes", async () => {
    await call("admin", "get", `/projects/${foreign}`).expect(404);
    await call("admin", "patch", `/projects/${foreign}`, {
      name: "Blocked edit",
    }).expect(404);
  });

  it("permits Super Admin global reads and organization filtering with read-only access", async () => {
    await call("global", "get", `/projects/${foreign}`).expect(200);
    const result = await call(
      "global",
      "get",
      `/projects?organizationId=${otherTenant}`,
    ).expect(200);
    expect(
      result.body.data.every(
        (project: { organizationId: string }) =>
          project.organizationId === String(otherTenant),
      ),
    ).toBe(true);
    await call("global", "patch", `/projects/${foreign}`, {
      name: "Blocked edit",
    }).expect(403);
    await call(
      "admin",
      "get",
      `/projects?organizationId=${otherTenant}`,
    ).expect(403);
  });

  it("limits Project Managers to assigned projects and operational edits", async () => {
    await call("manager", "get", `/projects/${assigned}`).expect(200);
    await call("manager", "patch", `/projects/${assigned}`, {
      status: "on_hold",
    }).expect(200);
    await call("manager", "get", `/projects/${unassigned}`).expect(404);
    await call("manager", "patch", `/projects/${unassigned}`, {
      name: "Blocked",
    }).expect(404);
    await call("manager", "patch", `/projects/${assigned}`, {
      budget: 1,
    }).expect(403);
    await call("manager", "patch", `/projects/${assigned}/team`, {
      teamMembers: [],
    }).expect(403);
    await call("manager", "get", "/projects/team-options").expect(403);
  });

  it("allows Site Engineers to read their projects without finances and rejects project edits", async () => {
    const result = await call(
      "engineer",
      "get",
      `/projects/${assigned}`,
    ).expect(200);
    expect(result.body.data).not.toHaveProperty("budget");
    await call("engineer", "patch", `/projects/${assigned}`, {
      name: "Blocked",
    }).expect(403);
  });

  it("restricts contractors to assigned projects and excludes budget, team and aggregate details", async () => {
    const result = await call(
      "contractor",
      "get",
      `/projects/${assigned}`,
    ).expect(200);
    for (const field of [
      "budget",
      "teamMembers",
      "projectManagers",
      "taskCount",
      "progress",
    ]) {
      expect(result.body.data).not.toHaveProperty(field);
    }
    await call("contractor", "get", `/projects/${unassigned}`).expect(404);
    await call("contractor", "get", `/projects/${assigned}/team`).expect(403);
    await call("contractor", "get", `/projects/${assigned}/phases`).expect(403);
    await call("contractor", "get", "/projects?sort=budget").expect(403);
  });

  it("rejects foreign, inactive and duplicate team assignments", async () => {
    for (const teamMembers of [
      [person("other")],
      [String(inactive)],
      [person("manager"), person("manager")],
    ]) {
      await call("admin", "patch", `/projects/${assigned}/team`, {
        teamMembers,
      }).expect(400);
    }
  });

  it("requires reassignment before removing users with active tasks", async () => {
    const task = await newTask({ assigneeIds: [person("engineer")] });
    await call("admin", "patch", `/projects/${assigned}/team`, {
      teamMembers: [person("manager")],
    }).expect(409);
    await update(task.id, task.version, {
      assigneeIds: [person("manager")],
    }).expect(200);
    await call("admin", "patch", `/projects/${assigned}/team`, {
      teamMembers: [person("manager")],
    }).expect(200);
    await call("engineer", "get", `/projects/${assigned}`).expect(404);
  });

  it("scopes project lists before pagination, counts, search and sorting", async () => {
    await call("admin", "patch", `/projects/${assigned}`, {
      name: "Unique Scope B",
    }).expect(200);
    await call("admin", "patch", `/projects/${unassigned}`, {
      name: "Unique Scope A",
    }).expect(200);
    await call("otherAdmin", "patch", `/projects/${foreign}`, {
      name: "Unique Scope C",
    }).expect(200);
    const result = await call(
      "admin",
      "get",
      "/projects?search=Unique%20Scope&sort=name&order=desc&limit=1&page=2",
    ).expect(200);
    expect(result.body.pagination).toMatchObject({
      total: 2,
      page: 2,
      totalPages: 2,
    });
    expect(result.body.data[0].name).toBe("Unique Scope A");
  });
});

describe("project phases and milestones", () => {
  it("creates a phase within the project and rejects an invalid date range", async () => {
    const id = await phase();
    await call("manager", "patch", `/phases/${id}`, {
      endDate: "2029-01-01",
    }).expect(400);
    const result = await call(
      "engineer",
      "get",
      `/projects/${assigned}/phases`,
    ).expect(200);
    expect(result.body.data[0]).toMatchObject({
      projectId: assigned,
      organizationId: String(tenant),
      name: phaseInput.name,
    });
  });

  it("rejects cross-project phases and nonexistent milestones on task and milestone creation", async () => {
    const response = await call(
      "admin",
      "post",
      `/projects/${unassigned}/phases`,
      phaseInput,
    ).expect(201);
    const phaseId = response.body.data._id as string;
    await call("admin", "post", `/projects/${assigned}/milestones`, {
      phaseId,
      title: "Inspection",
      dueDate: "2030-02-01",
    }).expect(400);
    await call("admin", "post", "/tasks", {
      ...taskInput,
      projectId: assigned,
      phaseId,
    }).expect(400);
    await call("admin", "post", "/tasks", {
      ...taskInput,
      projectId: assigned,
      milestoneId: String(new Types.ObjectId()),
    }).expect(400);
  });

  it("submits a milestone without an approval bypass and prevents removing its phase", async () => {
    const phaseId = await phase();
    const result = await call(
      "manager",
      "post",
      `/projects/${assigned}/milestones`,
      {
        phaseId,
        title: "Foundation ready",
        dueDate: "2020-01-01",
      },
    ).expect(201);
    const id = result.body.data._id as string;
    await call("manager", "patch", `/milestones/${id}`, {
      status: "completed",
    }).expect(400);
    await call("manager", "patch", `/milestones/${id}`, {
      submittedBy: person("manager"),
    }).expect(400);
    await call("engineer", "post", `/milestones/${id}/submit`, {}).expect(200);
    await call("engineer", "post", `/milestones/${id}/submit`, {}).expect(409);
    await call("manager", "delete", `/phases/${phaseId}`).expect(409);
    const saved = await Milestone.findById(id).orFail();
    expect(saved.status).toBe("pending_approval");
    expect(String(saved.submittedBy)).toBe(person("engineer"));
    expect(saved.completedAt).toBeNull();
    const list = await call(
      "manager",
      "get",
      `/projects/${assigned}/milestones`,
    ).expect(200);
    expect(list.body.data[0].delayed).toBe(true);
  });

  it("infers a milestone phase on a task and blocks phase reassignment while linked", async () => {
    const phaseId = await phase();
    const otherPhase = await phase();
    const response = await call(
      "manager",
      "post",
      `/projects/${assigned}/milestones`,
      {
        phaseId,
        title: "Milestone",
        dueDate: "2030-02-04",
      },
    ).expect(201);
    const milestoneId = response.body.data._id as string;
    const task = await newTask({ milestoneId });
    expect(String((await Task.findById(task.id))?.phaseId)).toBe(phaseId);
    await update(task.id, task.version, { phaseId: otherPhase }).expect(400);
    await call("manager", "patch", `/milestones/${milestoneId}`, {
      phaseId: otherPhase,
    }).expect(409);
  });
});

describe("task permissions and dependencies", () => {
  it("permits Site Engineer creation and status changes only for assigned tasks", async () => {
    const response = await call("engineer", "post", "/tasks", {
      ...taskInput,
      projectId: assigned,
      assigneeIds: [person("engineer")],
    }).expect(201);
    await call("engineer", "patch", `/tasks/${response.body.data.id}/status`, {
      version: 1,
      status: "in_progress",
    }).expect(200);
    const task = await newTask({ assigneeIds: [person("manager")] });
    await call("engineer", "patch", `/tasks/${task.id}/status`, {
      version: 1,
      status: "in_progress",
    }).expect(403);
    await call("engineer", "post", "/tasks", {
      ...taskInput,
      projectId: assigned,
      assigneeIds: [person("manager")],
    }).expect(403);
    await call("engineer", "post", "/tasks", {
      ...taskInput,
      projectId: unassigned,
    }).expect(404);
  });

  it("rejects foreign, nonmember and duplicate assignees", async () => {
    for (const assigneeIds of [
      [person("other")],
      [String(inactive)],
      [person("admin")],
      [person("engineer"), person("engineer")],
    ]) {
      await call("admin", "post", "/tasks", {
        ...taskInput,
        projectId: assigned,
        assigneeIds,
      }).expect(400);
    }
  });

  it("keeps unrelated contractor tasks, co-assignees and inaccessible prerequisites private", async () => {
    const other = await newTask({
      title: "Private prerequisite",
      assigneeIds: [person("engineer")],
    });
    const own = await newTask({
      assigneeIds: [person("contractor"), person("engineer")],
      dependencyIds: [other.id],
    });
    await call("contractor", "get", `/tasks/${other.id}`).expect(404);
    await call("contractor", "patch", `/tasks/${other.id}/status`, {
      version: 1,
      status: "in_progress",
    }).expect(404);
    const result = await call("contractor", "get", `/tasks/${own.id}`).expect(
      200,
    );
    expect(result.body.data).toMatchObject({
      assigneeIds: [person("contractor")],
      dependencyIds: [],
      dependencies: [],
      blocked: true,
    });
    await call("contractor", "patch", `/tasks/${own.id}/status`, {
      version: 1,
      status: "in_progress",
    }).expect(200);
    const list = await call(
      "contractor",
      "get",
      `/tasks?projectId=${assigned}`,
    ).expect(200);
    expect(list.body.data.map((task: { id: string }) => task.id)).toEqual([
      own.id,
    ]);
    expect(list.body.pagination.total).toBe(1);
  });

  it("rejects self, duplicate, foreign and cross-project dependencies", async () => {
    const task = await newTask();
    const other = await newTask({}, unassigned);
    const foreignTask = await call("otherAdmin", "post", "/tasks", {
      ...taskInput,
      projectId: foreign,
    }).expect(201);
    for (const dependencyIds of [
      [task.id],
      [other.id],
      [foreignTask.body.data.id],
      [other.id, other.id],
    ]) {
      await update(task.id, task.version, { dependencyIds }).expect(400);
    }
  });

  it("rejects indirect dependency cycles", async () => {
    const a = await newTask();
    const b = await newTask({ dependencyIds: [a.id] });
    const c = await newTask({ dependencyIds: [b.id] });
    await update(a.id, a.version, { dependencyIds: [c.id] }).expect(409);
    expect((await Task.findById(a.id))?.dependencyIds).toHaveLength(0);
  });

  it("requires complete prerequisites and verifies progress and completion timestamps", async () => {
    const first = await newTask();
    const second = await newTask({ dependencyIds: [first.id] });
    await changeStatus(second.id, second.version, "done").expect(409);
    await call("admin", "post", "/tasks", {
      ...taskInput,
      projectId: assigned,
      status: "done",
      dependencyIds: [first.id],
    }).expect(409);
    const finished = await changeStatus(first.id, first.version, "done").expect(
      200,
    );
    expect(finished.body.data.completedAt).toBeTruthy();
    expect(finished.body.data.version).toBe(2);
    const project = await call("admin", "get", `/projects/${assigned}`).expect(
      200,
    );
    expect(project.body.data).toMatchObject({ progress: 50, taskCount: 2 });
    await changeStatus(second.id, second.version, "done").expect(200);
  });

  it("protects completed dependents against prerequisite reopening or adding an unfinished prerequisite", async () => {
    const complete = await newTask({ status: "done" });
    const child = await newTask({
      status: "done",
      dependencyIds: [complete.id],
    });
    const unfinished = await newTask();
    await changeStatus(complete.id, complete.version, "todo").expect(409);
    await update(child.id, child.version, {
      dependencyIds: [complete.id, unfinished.id],
    }).expect(409);
  });

  it("rejects deletion of a referenced prerequisite", async () => {
    const first = await newTask();
    await newTask({ dependencyIds: [first.id] });
    await call("admin", "delete", `/tasks/${first.id}`).expect(409);
    expect(await Task.findById(first.id)).not.toBeNull();
  });
});

describe("concurrent task mutations", () => {
  it("uses an atomic version check to accept one update and reject one stale write", async () => {
    const task = await newTask();
    const results = await Promise.all([
      update(task.id, task.version, { title: "First edit" }),
      changeStatus(task.id, task.version, "in_review"),
    ]);
    expect(results.map((response) => response.status).sort()).toEqual([
      200, 409,
    ]);
    expect((await Task.findById(task.id))?.version).toBe(task.version + 1);
  });

  it("serializes concurrent changes that would create a cycle", async () => {
    const first = await newTask();
    const second = await newTask();
    const results = await Promise.all([
      update(first.id, first.version, { dependencyIds: [second.id] }),
      update(second.id, second.version, { dependencyIds: [first.id] }),
    ]);
    expect(results.map((response) => response.status).sort()).toEqual([
      200, 409,
    ]);
    const tasks = await Task.find({ _id: { $in: [first.id, second.id] } });
    expect(tasks.map((task) => task.dependencyIds.length).sort()).toEqual([
      0, 1,
    ]);
  });

  it("keeps dependencies valid during concurrent completion and reopening", async () => {
    const prerequisite = await newTask({ status: "done" });
    const dependent = await newTask({ dependencyIds: [prerequisite.id] });
    const results = await Promise.all([
      changeStatus(prerequisite.id, prerequisite.version, "todo"),
      changeStatus(dependent.id, dependent.version, "done"),
    ]);
    expect(results.map((response) => response.status).sort()).toEqual([
      200, 409,
    ]);
    const updatedPrerequisite = await Task.findById(prerequisite.id).orFail();
    const updatedDependent = await Task.findById(dependent.id).orFail();
    expect(updatedDependent.status === "done").toBe(
      updatedPrerequisite.status === "done",
    );
  });
});

describe("comments and list queries", () => {
  it("keeps the task assignee picker scoped to accessible projects", async () => {
    await newTask({ assigneeIds: [person("engineer")] });
    await call("otherAdmin", "post", "/tasks", {
      ...taskInput,
      projectId: foreign,
      assigneeIds: [person("other")],
    }).expect(201);
    const result = await call(
      "manager",
      "get",
      `/tasks/assignee-options?projectId=${assigned}`,
    ).expect(200);
    expect(result.body.data).toEqual([
      { id: person("engineer"), name: "engineer" },
    ]);
    const all = await call("manager", "get", "/tasks/assignee-options").expect(
      200,
    );
    expect(all.body.data).not.toContainEqual({
      id: person("other"),
      name: "other",
    });
    await call(
      "manager",
      "get",
      `/tasks/assignee-options?projectId=${foreign}`,
    ).expect(404);
    await call("contractor", "get", "/tasks/assignee-options").expect(403);
  });
  it("allows comments with plain-text content without touching task versions", async () => {
    const task = await newTask({ assigneeIds: [person("contractor")] });
    await call("contractor", "post", `/tasks/${task.id}/comments`, {
      content: "<b>Site note</b>",
    }).expect(201);
    await call("engineer", "post", `/tasks/${task.id}/comments`, {
      content: "Review tomorrow",
    }).expect(201);
    const comments = await call(
      "contractor",
      "get",
      `/tasks/${task.id}/comments?limit=1&page=2`,
    ).expect(200);
    expect(comments.body.data[0]).toMatchObject({
      authorName: "contractor",
      content: "<b>Site note</b>",
    });
    expect(comments.body.data[0]).not.toHaveProperty("email");
    expect((await Task.findById(task.id))?.version).toBe(task.version);
  });

  it("rejects unauthorized, empty and injected-author comments", async () => {
    const task = await newTask();
    await call("contractor", "post", `/tasks/${task.id}/comments`, {
      content: "Blocked",
    }).expect(404);
    await call("admin", "post", `/tasks/${task.id}/comments`, {
      content: "   ",
    }).expect(400);
    await call("admin", "post", `/tasks/${task.id}/comments`, {
      content: "Injected",
      authorId: person("engineer"),
    }).expect(400);
    await call("global", "post", `/tasks/${task.id}/comments`, {
      content: "Read only",
    }).expect(403);
  });

  it("scopes task filtering and counts and sorts before pagination", async () => {
    await newTask({
      title: "Needle Alpha",
      priority: "high",
      dueDate: "2020-01-01",
    });
    const bravo = await newTask({
      title: "Needle Bravo",
      priority: "high",
      dueDate: "2020-01-01",
    });
    await newTask(
      { title: "Needle Charlie", priority: "high", dueDate: "2020-01-01" },
      unassigned,
    );
    await call("otherAdmin", "post", "/tasks", {
      ...taskInput,
      title: "Needle Zulu",
      projectId: foreign,
    }).expect(201);
    const result = await call(
      "manager",
      "get",
      `/tasks?projectId=${assigned}&search=Needle&priority=high&overdue=true&sort=title&order=desc&limit=1`,
    ).expect(200);
    expect(result.body.data[0].id).toBe(bravo.id);
    expect(result.body.pagination).toMatchObject({ total: 2, totalPages: 2 });
    const across = await call("manager", "get", "/tasks?search=Needle").expect(
      200,
    );
    expect(across.body.pagination.total).toBe(2);
    await call("manager", "get", `/tasks?projectId=${unassigned}`).expect(404);
  });
});

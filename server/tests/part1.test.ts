import { randomBytes } from "node:crypto";
import jwt from "jsonwebtoken";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import type { Environment } from "../src/config/env";
import { Organization } from "../src/models/organization.model";
import { User } from "../src/models/user.model";
import { UserRole } from "../src/types/auth";
import { startTestDatabase } from "./test-database";

const origin = "http://localhost:5173";
const password = "Test" + randomBytes(16).toString("hex");
const env: Environment = {
  NODE_ENV: "test",
  PORT: 4000,
  MONGODB_URI: "",
  JWT_SECRET: randomBytes(32).toString("hex"),
  JWT_EXPIRES_IN_SECONDS: 28800,
  FRONTEND_ORIGIN: origin,
};
const app = createApp(env);
const organizationData = {
  name: "Example Organization",
  slug: "example",
  email: "office@example.com",
  phone: "555-0100",
  address: "12 Test Lane",
};
const names = {
  super: "super@example.com",
  admin: "admin@example.com",
  manager: "manager@example.com",
  engineer: "engineer@example.com",
  contractor: "contractor@example.com",
  other: "other@example.com",
  inactive: "inactive@example.com",
  dormant: "dormant@example.com",
};
let closeDatabase: (() => Promise<void>) | undefined;
let tenantId: string;
let otherTenantId: string;
let adminId: string;
let otherUserId: string;
let superCookie: string;
let tenantCookie: string;

function login(email: string, input = password) {
  return request(app)
    .post("/api/auth/login")
    .set("Origin", origin)
    .send({ email, password: input });
}

function cookieOf(response: request.Response) {
  const cookies = response.headers["set-cookie"] as unknown as string[];
  return cookies[0].split(";")[0];
}

beforeAll(async () => {
  closeDatabase = await startTestDatabase();
  const tenant = await Organization.create({
    ...organizationData,
    name: "Tenant One",
    slug: "tenant-one",
  });
  const otherTenant = await Organization.create({
    ...organizationData,
    name: "Tenant Two",
    slug: "tenant-two",
  });
  const dormantTenant = await Organization.create({
    ...organizationData,
    name: "Dormant Tenant",
    slug: "dormant",
    isActive: false,
  });
  tenantId = tenant.id;
  otherTenantId = otherTenant.id;
  const createUser = (
    email: string,
    role: UserRole,
    organizationId: string | null,
    isActive = true,
  ) =>
    User.create({
      name: email.split("@")[0],
      email,
      password,
      role,
      organizationId,
      isActive,
    });
  await createUser(names.super, UserRole.SUPER_ADMIN, null);
  adminId = (
    await createUser(names.admin, UserRole.ORGANIZATION_ADMIN, tenantId)
  ).id;
  await createUser(names.manager, UserRole.PROJECT_MANAGER, tenantId);
  await createUser(names.engineer, UserRole.SITE_ENGINEER, tenantId);
  await createUser(names.contractor, UserRole.CONTRACTOR, tenantId);
  otherUserId = (
    await createUser(names.other, UserRole.ORGANIZATION_ADMIN, otherTenantId)
  ).id;
  await createUser(names.inactive, UserRole.CONTRACTOR, tenantId, false);
  await createUser(
    names.dormant,
    UserRole.ORGANIZATION_ADMIN,
    dormantTenant.id,
  );
  superCookie = cookieOf(await login(names.super).expect(200));
  tenantCookie = cookieOf(await login(names.admin).expect(200));
});

afterAll(async () => {
  await closeDatabase?.();
});

describe("sessions", () => {
  it.each([
    names.super,
    names.admin,
    names.manager,
    names.engineer,
    names.contractor,
  ])("signs in %s and restores the session", async (email) => {
    const response = await login(email).expect(200);
    const cookies = response.headers["set-cookie"];
    expect(cookies[0]).toContain("HttpOnly");
    expect(cookies[0]).toContain("SameSite=Lax");
    expect(response.body.data.lastLoginAt).toBeTruthy();
    expect(response.body.data).not.toHaveProperty("password");
    expect(response.body.data).not.toHaveProperty("token");
    const current = await request(app)
      .get("/api/auth/me")
      .set("Cookie", cookieOf(response))
      .expect(200);
    expect(current.body.data.email).toBe(email);
    expect(current.body.data.organizationName).toBe(
      email === names.super ? null : "Tenant One",
    );
  });

  it("rejects an invalid password", async () => {
    await login(names.admin, "wrong-password").expect(401);
  });

  it("rejects an inactive user", async () => {
    await login(names.inactive).expect(403);
  });

  it("rejects a user from an inactive organization", async () => {
    await login(names.dormant).expect(403);
  });

  it("requires a valid cookie on protected endpoints", async () => {
    await request(app).get("/api/users").expect(401);
    await request(app)
      .get("/api/auth/me")
      .set("Cookie", "sitetrack_session=invalid")
      .expect(401);
  });

  it("rejects expired sessions and sessions signed by another key", async () => {
    const claims = {
      subject: adminId,
      issuer: "sitetrack",
      algorithm: "HS256" as const,
    };
    const tokens = [
      jwt.sign({}, env.JWT_SECRET, { ...claims, expiresIn: -1 }),
      jwt.sign({}, randomBytes(32).toString("hex"), {
        ...claims,
        expiresIn: 3600,
      }),
    ];
    for (const token of tokens) {
      await request(app)
        .get("/api/auth/me")
        .set("Cookie", "sitetrack_session=" + token)
        .expect(401);
    }
  });

  it("rate limits repeated rejected login requests", async () => {
    const rateLimitedApp = createApp(env);
    const invalidLogin = () =>
      request(rateLimitedApp)
        .post("/api/auth/login")
        .set("Origin", origin)
        .send({ email: "", password: "" });
    for (let attempt = 0; attempt < 20; attempt++)
      await invalidLogin().expect(400);
    await invalidLogin().expect(429);
  });

  it("tracks separate sign-in limits for clients behind a trusted proxy", async () => {
    const proxiedApp = createApp({
      ...env,
      TRUSTED_PROXY_IPS: ["127.0.0.1", "::1"],
    });
    const directApp = createApp({
      ...env,
      TRUSTED_PROXY_IPS: ["203.0.113.10"],
    });
    const remaining = async (app: ReturnType<typeof createApp>, ip: string) => {
      const response = await request(app)
        .post("/api/auth/login")
        .set("Origin", origin)
        .set("X-Forwarded-For", ip)
        .send({ email: "", password: "" })
        .expect(400);
      return response.headers.ratelimit;
    };

    expect(await remaining(proxiedApp, "192.0.2.1")).toMatch(/\br=19\b/);
    expect(await remaining(proxiedApp, "192.0.2.2")).toMatch(/\br=19\b/);
    expect(await remaining(proxiedApp, "192.0.2.1")).toMatch(/\br=18\b/);
    expect(await remaining(directApp, "192.0.2.1")).toMatch(/\br=19\b/);
    expect(await remaining(directApp, "192.0.2.2")).toMatch(/\br=18\b/);
  });

  it("clears the session cookie on logout", async () => {
    const agent = request.agent(app);
    await agent
      .post("/api/auth/login")
      .set("Origin", origin)
      .send({ email: names.manager, password })
      .expect(200);
    const response = await agent
      .post("/api/auth/logout")
      .set("Origin", origin)
      .expect(200);
    expect(response.headers["set-cookie"][0]).toMatch(/^sitetrack_session=;/);
    await agent.get("/api/auth/me").expect(401);
  });

  it("rejects state-changing requests without a matching Origin", async () => {
    await request(app).post("/api/auth/logout").expect(403);
    await request(app)
      .post("/api/auth/logout")
      .set("Origin", "https://example.com")
      .expect(403);
  });

  it("checks current user and organization state on existing sessions", async () => {
    const organization = await Organization.create({
      ...organizationData,
      slug: "access-check",
    });
    const member = await User.create({
      name: "Access Check",
      email: "access-check@example.com",
      password,
      role: UserRole.PROJECT_MANAGER,
      organizationId: organization._id,
    });
    const cookie = cookieOf(await login(member.email).expect(200));
    await Organization.updateOne(
      { _id: organization._id },
      { isActive: false },
    );
    await request(app).get("/api/auth/me").set("Cookie", cookie).expect(401);
    await Organization.updateOne({ _id: organization._id }, { isActive: true });
    await User.updateOne({ _id: member._id }, { isActive: false });
    await request(app).get("/api/auth/me").set("Cookie", cookie).expect(401);
  });
});

describe("organization administration", () => {
  it("allows the Super Admin to create, edit and deactivate an organization", async () => {
    const created = await request(app)
      .post("/api/organizations")
      .set("Origin", origin)
      .set("Cookie", superCookie)
      .send({
        ...organizationData,
        slug: "  New-Organization  ",
        email: "OFFICE@EXAMPLE.COM",
      })
      .expect(201);
    expect(created.body.data).toMatchObject({
      slug: "new-organization",
      email: "office@example.com",
    });
    const path = `/api/organizations/${created.body.data._id}`;
    await request(app)
      .patch(path)
      .set("Origin", origin)
      .set("Cookie", superCookie)
      .send({ name: "Renamed" })
      .expect(200);
    await request(app)
      .patch(path + "/status")
      .set("Origin", origin)
      .set("Cookie", superCookie)
      .send({ isActive: false })
      .expect(200);
    const list = await request(app)
      .get("/api/organizations?search=renamed&status=inactive&limit=1")
      .set("Cookie", superCookie)
      .expect(200);
    expect(list.body.data).toHaveLength(1);
    expect(list.body.pagination).toMatchObject({ total: 1, limit: 1 });
  });

  it("limits organization admins to permitted details on their own organization", async () => {
    await request(app)
      .get(`/api/organizations/${tenantId}`)
      .set("Cookie", tenantCookie)
      .expect(200);
    await request(app)
      .get(`/api/organizations/${otherTenantId}`)
      .set("Cookie", tenantCookie)
      .expect(404);
    await request(app)
      .get("/api/organizations")
      .set("Cookie", tenantCookie)
      .expect(403);
    await request(app)
      .patch(`/api/organizations/${tenantId}`)
      .set("Cookie", tenantCookie)
      .set("Origin", origin)
      .send({ slug: "changed" })
      .expect(400);
    await request(app)
      .patch(`/api/organizations/${tenantId}/status`)
      .set("Cookie", tenantCookie)
      .set("Origin", origin)
      .send({ isActive: false })
      .expect(403);
  });
});

describe("user administration", () => {
  it("keeps one active Organization Admin across concurrent demotion and deactivation", async () => {
    const organization = await Organization.create({
      ...organizationData,
      slug: "concurrent-admins",
    });
    const [first, second] = await Promise.all(
      ["first", "second"].map((name) =>
        User.create({
          name,
          email: `${name}.concurrent@example.com`,
          password,
          role: UserRole.ORGANIZATION_ADMIN,
          organizationId: organization._id,
        }),
      ),
    );
    const responses = await Promise.all([
      request(app)
        .patch(`/api/users/${first.id}/status`)
        .set("Origin", origin)
        .set("Cookie", superCookie)
        .send({ isActive: false }),
      request(app)
        .patch(`/api/users/${second.id}`)
        .set("Origin", origin)
        .set("Cookie", superCookie)
        .send({ role: UserRole.PROJECT_MANAGER }),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([
      200, 409,
    ]);
    expect(
      await User.countDocuments({
        organizationId: organization._id,
        role: UserRole.ORGANIZATION_ADMIN,
        isActive: true,
      }),
    ).toBe(1);
  });

  const newMember = {
    name: "New Member",
    email: "member.new@example.com",
    role: UserRole.SITE_ENGINEER,
    password,
  };

  it("creates users within the authenticated organization and stores a hidden bcrypt hash", async () => {
    const response = await request(app)
      .post("/api/users")
      .set("Origin", origin)
      .set("Cookie", tenantCookie)
      .send(newMember)
      .expect(201);
    expect(response.body.data).toMatchObject({
      organizationId: tenantId,
      email: newMember.email,
    });
    expect(response.body.data).not.toHaveProperty("password");
    const normal = await User.findById(response.body.data.id);
    expect(normal?.password).toBeUndefined();
    const stored = await User.findById(response.body.data.id).select(
      "+password",
    );
    expect(stored?.password).toMatch(/^\$2[ab]\$/);
    const detail = await request(app)
      .get(`/api/users/${response.body.data.id}`)
      .set("Cookie", tenantCookie)
      .expect(200);
    expect(detail.body.data).not.toHaveProperty("password");
    await request(app)
      .post("/api/users")
      .set("Origin", origin)
      .set("Cookie", tenantCookie)
      .send(newMember)
      .expect(409);
  });

  it.each([UserRole.SUPER_ADMIN, UserRole.ORGANIZATION_ADMIN])(
    "rejects tenant assignment of %s",
    async (role) => {
      await request(app)
        .post("/api/users")
        .set("Origin", origin)
        .set("Cookie", tenantCookie)
        .send({ ...newMember, role })
        .expect(403);
    },
  );

  it("rejects direct access and updates across tenants", async () => {
    const path = `/api/users/${otherUserId}`;
    await request(app).get(path).set("Cookie", tenantCookie).expect(404);
    await request(app)
      .patch(path)
      .set("Origin", origin)
      .set("Cookie", tenantCookie)
      .send({ name: "Cross tenant" })
      .expect(404);
    await request(app)
      .patch(path + "/status")
      .set("Origin", origin)
      .set("Cookie", tenantCookie)
      .send({ isActive: false })
      .expect(404);
    expect((await User.findById(otherUserId))?.name).toBe("other");
  });

  it("rejects supplied tenant IDs on creation, updates and list filters", async () => {
    await request(app)
      .post("/api/users")
      .set("Origin", origin)
      .set("Cookie", tenantCookie)
      .send({ ...newMember, organizationId: otherTenantId })
      .expect(403);
    await request(app)
      .patch(`/api/users/${adminId}`)
      .set("Origin", origin)
      .set("Cookie", tenantCookie)
      .send({ organizationId: otherTenantId })
      .expect(400);
    await request(app)
      .get(`/api/users?organizationId=${otherTenantId}`)
      .set("Cookie", tenantCookie)
      .expect(403);
  });

  it.each([names.manager, names.contractor, names.engineer])(
    "rejects administrative API access by %s",
    async (email) => {
      const cookie = cookieOf(await login(email).expect(200));
      await request(app).get("/api/users").set("Cookie", cookie).expect(403);
      await request(app)
        .get(`/api/organizations/${tenantId}`)
        .set("Cookie", cookie)
        .expect(403);
    },
  );

  it("validates request bodies, identifiers, search literals and query parameters", async () => {
    await request(app)
      .post("/api/users")
      .set("Origin", origin)
      .set("Cookie", tenantCookie)
      .send({ ...newMember, password: "weak" })
      .expect(400);
    await request(app)
      .get("/api/users/invalid")
      .set("Cookie", tenantCookie)
      .expect(400);
    await request(app)
      .get("/api/users?limit=101&sort=password")
      .set("Cookie", tenantCookie)
      .expect(400);
    const literal = await request(app)
      .get("/api/users?search=.*")
      .set("Cookie", tenantCookie)
      .expect(200);
    expect(literal.body.data).toEqual([]);
  });

  it("returns only tenant users and paginates the scoped results", async () => {
    const response = await request(app)
      .get("/api/users?limit=2&page=2&order=desc&sort=email")
      .set("Cookie", tenantCookie)
      .expect(200);
    const expectedTotal = await User.countDocuments({
      organizationId: tenantId,
    });
    expect(response.body.pagination).toMatchObject({
      page: 2,
      limit: 2,
      total: expectedTotal,
    });
    expect(response.body.data).toHaveLength(2);
    for (const user of response.body.data) {
      expect(user.organizationId).toBe(tenantId);
      expect(user).not.toHaveProperty("password");
    }
    const global = await request(app)
      .get(`/api/users?organizationId=${otherTenantId}`)
      .set("Cookie", superCookie)
      .expect(200);
    expect(global.body.data).toHaveLength(1);
    expect(global.body.data[0].id).toBe(otherUserId);
  });

  it("protects the last active Organization Admin and prevents self-deactivation", async () => {
    const path = `/api/users/${adminId}`;
    await request(app)
      .patch(path + "/status")
      .set("Origin", origin)
      .set("Cookie", tenantCookie)
      .send({ isActive: false })
      .expect(403);
    await request(app)
      .patch(path + "/status")
      .set("Origin", origin)
      .set("Cookie", superCookie)
      .send({ isActive: false })
      .expect(409);
    await request(app)
      .patch(path)
      .set("Origin", origin)
      .set("Cookie", superCookie)
      .send({ role: UserRole.PROJECT_MANAGER })
      .expect(409);
  });

  it("prevents escalation, peer admin edits and modifications to Super Admin accounts", async () => {
    const contractor = await User.findOne({ email: names.contractor }).orFail();
    const superAdmin = await User.findOne({ email: names.super }).orFail();
    await request(app)
      .patch(`/api/users/${contractor.id}`)
      .set("Origin", origin)
      .set("Cookie", tenantCookie)
      .send({ role: UserRole.ORGANIZATION_ADMIN })
      .expect(403);
    await request(app)
      .patch(`/api/users/${superAdmin.id}`)
      .set("Origin", origin)
      .set("Cookie", superCookie)
      .send({ name: "Renamed" })
      .expect(403);
    await request(app)
      .post("/api/users")
      .set("Origin", origin)
      .set("Cookie", superCookie)
      .send({ ...newMember, role: UserRole.SUPER_ADMIN })
      .expect(403);
    const peer = await request(app)
      .post("/api/users")
      .set("Origin", origin)
      .set("Cookie", superCookie)
      .send({
        ...newMember,
        email: "peer@example.com",
        role: UserRole.ORGANIZATION_ADMIN,
        organizationId: tenantId,
      })
      .expect(201);
    await request(app)
      .patch(`/api/users/${peer.body.data.id}`)
      .set("Origin", origin)
      .set("Cookie", tenantCookie)
      .send({ name: "Renamed" })
      .expect(403);
    await request(app)
      .patch(`/api/users/${peer.body.data.id}/status`)
      .set("Origin", origin)
      .set("Cookie", superCookie)
      .send({ isActive: false })
      .expect(200);
  });
});

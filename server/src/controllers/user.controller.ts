import { recordActivity } from "../services/activity.service";
import { actorOf } from "../services/project-access.service";
import { publishChange } from "../services/realtime.service";
import type { RequestHandler } from "express";
import mongoose, { type HydratedDocument } from "mongoose";
import { z } from "zod";
import { HttpError } from "../middleware/error.middleware";
import { Organization } from "../models/organization.model";
import { Contractor } from "../models/contractor.model";
import { publicUser, User, type UserFields } from "../models/user.model";
import { UserRole, type TenantScope } from "../types/auth";
import {
  email,
  listQuery,
  name,
  objectId,
  pageInfo,
  password,
  phone,
  searchPattern,
  status,
} from "../utils/validation";

const role = z.enum(UserRole);
const newUser = z.strictObject({
  name,
  email,
  password,
  role,
  phone: phone.optional(),
  organizationId: objectId.optional(),
});
const updateUser = z.strictObject({ name, email, phone, role }).partial();
const userList = z.strictObject({
  ...listQuery,
  role: role.optional(),
  organizationId: objectId.optional(),
  sort: z.enum(["name", "email", "role", "createdAt"]).default("name"),
});

function checkAssignableRole(
  requestedRole: UserRole,
  actorRole: UserRole | undefined,
) {
  if (
    requestedRole === UserRole.SUPER_ADMIN ||
    (requestedRole === UserRole.ORGANIZATION_ADMIN &&
      actorRole !== UserRole.SUPER_ADMIN)
  ) {
    throw new HttpError(403, "You cannot assign this role");
  }
}

export const list: RequestHandler = async (req, res) => {
  const { organizationId: tenantId } = res.locals.tenantScope;
  const { page, limit, search, role, status, organizationId, sort, order } =
    userList.parse(req.query);
  if (tenantId && organizationId)
    throw new HttpError(
      403,
      "Organization filtering requires Super Admin access",
    );
  const pattern = searchPattern(search);
  const filter = {
    ...((tenantId || organizationId) && {
      organizationId: tenantId ?? organizationId,
    }),
    ...(search && { $or: [{ name: pattern }, { email: pattern }] }),
    ...(role && { role }),
    ...(status && { isActive: status === "active" }),
  };
  const [users, total] = await Promise.all([
    User.find(filter)
      .sort({ [sort]: order, _id: 1 })
      .skip((page - 1) * limit)
      .limit(limit),
    User.countDocuments(filter),
  ]);
  const organizationIds = users.flatMap((user) =>
    user.organizationId ? [user.organizationId] : [],
  );
  const organizations = await Organization.find({
    _id: { $in: organizationIds },
  }).select("name");
  const names = new Map(
    organizations.map((organization) => [organization.id, organization.name]),
  );
  const data = users.map((user) => ({
    ...publicUser(user),
    organizationName: user.organizationId
      ? (names.get(user.organizationId.toString()) ?? null)
      : null,
  }));
  res.json({ success: true, data, pagination: pageInfo(page, limit, total) });
};

export const create: RequestHandler = async (req, res) => {
  const { organizationId: tenantId } = res.locals.tenantScope;
  const { name, email, password, role, phone, organizationId } = newUser.parse(
    req.body,
  );
  checkAssignableRole(role, req.currentUser?.role);
  if (tenantId && organizationId)
    throw new HttpError(403, "Your organization is assigned automatically");
  const targetId = tenantId ?? organizationId;
  if (!targetId) throw new HttpError(400, "Select an organization");

  const organization = await Organization.findOne({
    _id: targetId,
    isActive: true,
  });
  if (!organization) throw new HttpError(404, "Active organization not found");
  const user = await User.create({
    name,
    email,
    password,
    role,
    phone,
    organizationId: organization._id,
  });
  await recordActivity(actorOf(req), "user.created", user);
  res.status(201).json({ success: true, data: publicUser(user) });
};

export const get: RequestHandler = async (req, res) => {
  const _id = objectId.parse(req.params.id);
  const user = await User.findOne({ _id, ...res.locals.tenantScope });
  if (!user) throw new HttpError(404, "User not found");
  res.json({ success: true, data: publicUser(user) });
};

function checkEditableUser(
  actorId: string | undefined,
  actorRole: UserRole | undefined,
  targetId: string,
  targetRole: UserRole,
) {
  if (targetRole === UserRole.SUPER_ADMIN)
    throw new HttpError(403, "Super Admin accounts cannot be modified here");
  if (
    actorRole === UserRole.ORGANIZATION_ADMIN &&
    targetRole === UserRole.ORGANIZATION_ADMIN &&
    actorId !== targetId
  ) {
    throw new HttpError(403, "You cannot modify another Organization Admin");
  }
}

async function saveUserChanges(
  filter: { _id: string } & TenantScope,
  user: HydratedDocument<UserFields>,
  fields: z.infer<typeof updateUser> & { isActive?: boolean },
) {
  const current = { ...filter, role: user.role, isActive: user.isActive };
  const options = { returnDocument: "after", runValidators: true } as const;
  if (
    user.role === UserRole.CONTRACTOR &&
    fields.role !== undefined &&
    fields.role !== user.role
  ) {
    return mongoose.connection.transaction(async (session) => {
      const updated = await User.findOneAndUpdate(
        current,
        { $set: fields },
        { ...options, session },
      );
      if (
        updated &&
        (await Contractor.exists({
          organizationId: user.organizationId,
          userId: user._id,
        }).session(session))
      ) {
        throw new HttpError(
          409,
          "The linked contractor profile requires this account to keep the Contractor role",
        );
      }
      return updated;
    });
  }
  const removesActiveAdmin =
    user.role === UserRole.ORGANIZATION_ADMIN &&
    user.isActive &&
    (fields.isActive === false ||
      (fields.role !== undefined && fields.role !== user.role));

  if (!removesActiveAdmin)
    return User.findOneAndUpdate(current, { $set: fields }, options);

  const organizationId = user.organizationId;
  if (!organizationId)
    throw new HttpError(409, "The administrator is missing an organization");

  return mongoose.connection.transaction(async (session) => {
    // Write the same organization document for every reduction in its active admin count.
    const organization = await Organization.updateOne(
      { _id: organizationId },
      { $inc: { __v: 1 } },
      { session, timestamps: false },
    );
    if (!organization.matchedCount)
      throw new HttpError(
        409,
        "The administrator's organization is unavailable",
      );

    const otherAdmin = await User.exists({
      organizationId,
      role: UserRole.ORGANIZATION_ADMIN,
      isActive: true,
      _id: { $ne: user._id },
    }).session(session);
    if (!otherAdmin)
      throw new HttpError(
        409,
        "The organization must keep at least one active Organization Admin",
      );

    const updated = await User.findOneAndUpdate(
      current,
      { $set: fields },
      { ...options, session },
    );
    if (!updated)
      throw new HttpError(409, "User access changed. Reload and try again");
    return updated;
  });
}

export const update: RequestHandler = async (req, res) => {
  const filter = {
    _id: objectId.parse(req.params.id),
    ...res.locals.tenantScope,
  };
  const user = await User.findOne(filter);
  if (!user) throw new HttpError(404, "User not found");
  const actor = req.currentUser;
  checkEditableUser(actor?.id, actor?.role, user.id, user.role);
  const fields = updateUser.parse(req.body);
  if (!Object.keys(fields).length)
    throw new HttpError(400, "Provide at least one field to update");
  if (fields.role !== undefined && fields.role !== user.role) {
    if (actor?.id === user.id)
      throw new HttpError(403, "You cannot change your own role");
    checkAssignableRole(fields.role, actor?.role);
  }

  const updated = await saveUserChanges(filter, user, fields);
  if (!updated)
    throw new HttpError(409, "User access changed. Reload and try again");
  if (updated.role !== user.role) {
    await recordActivity(actorOf(req), "user.role_changed", updated);
    publishChange("access", {
      organizationId: updated.organizationId,
      userId: updated._id,
    });
  }
  res.json({ success: true, data: publicUser(updated) });
};

export const setStatus: RequestHandler = async (req, res) => {
  const filter = {
    _id: objectId.parse(req.params.id),
    ...res.locals.tenantScope,
  };
  const { isActive } = status.parse(req.body);
  const user = await User.findOne(filter);
  if (!user) throw new HttpError(404, "User not found");
  const actor = req.currentUser;
  checkEditableUser(actor?.id, actor?.role, user.id, user.role);
  if (!isActive && actor?.id === user.id)
    throw new HttpError(403, "You cannot deactivate your own account");
  const updated = await saveUserChanges(filter, user, { isActive });
  if (!updated)
    throw new HttpError(409, "User access changed. Reload and try again");
  if (updated.isActive !== user.isActive) {
    await recordActivity(
      actorOf(req),
      isActive ? "user.activated" : "user.deactivated",
      updated,
    );
    publishChange("access", {
      organizationId: updated.organizationId,
      userId: updated._id,
    });
  }
  res.json({ success: true, data: publicUser(updated) });
};

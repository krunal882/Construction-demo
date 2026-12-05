import { recordActivity } from "../services/activity.service";
import { actorOf } from "../services/project-access.service";
import { publishChange } from "../services/realtime.service";
import type { RequestHandler } from "express";
import { z } from "zod";
import { HttpError } from "../middleware/error.middleware";
import { Organization } from "../models/organization.model";
import { UserRole } from "../types/auth";
import {
  email,
  listQuery,
  name,
  objectId,
  pageInfo,
  phone,
  searchPattern,
  status,
} from "../utils/validation";

const details = {
  name,
  email,
  phone: phone.min(1),
  address: z.string().trim().min(1).max(250),
};
const slug = z
  .string()
  .trim()
  .toLowerCase()
  .min(1)
  .max(80)
  .regex(
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    "Use letters, numbers and single hyphens",
  );
const newOrganization = z.strictObject({ ...details, slug });
const updateOrganization = newOrganization.partial();
const updateTenantOrganization = z.strictObject(details).partial();
const organizationList = z.strictObject({
  ...listQuery,
  sort: z.enum(["name", "slug", "createdAt"]).default("name"),
});

export const list: RequestHandler = async (req, res) => {
  const { page, limit, search, status, sort, order } = organizationList.parse(
    req.query,
  );
  const pattern = searchPattern(search);
  const filter = {
    ...(search && {
      $or: [{ name: pattern }, { slug: pattern }, { email: pattern }],
    }),
    ...(status && { isActive: status === "active" }),
  };
  const [data, total] = await Promise.all([
    Organization.find(filter)
      .sort({ [sort]: order, _id: 1 })
      .skip((page - 1) * limit)
      .limit(limit),
    Organization.countDocuments(filter),
  ]);
  res.json({ success: true, data, pagination: pageInfo(page, limit, total) });
};

export const create: RequestHandler = async (req, res) => {
  const { name, slug, email, phone, address } = newOrganization.parse(req.body);
  const organization = await Organization.create({
    name,
    slug,
    email,
    phone,
    address,
  });
  await recordActivity(actorOf(req), "organization.created", {
    _id: organization._id,
    organizationId: organization._id,
  });
  res.status(201).json({ success: true, data: organization });
};

function organizationFilter(id: unknown, organizationId: unknown) {
  const _id = objectId.parse(id);
  if (organizationId && _id.toLowerCase() !== String(organizationId)) {
    throw new HttpError(404, "Organization not found");
  }
  return { _id };
}

export const get: RequestHandler = async (req, res) => {
  const organization = await Organization.findOne(
    organizationFilter(req.params.id, res.locals.tenantScope.organizationId),
  );
  if (!organization) throw new HttpError(404, "Organization not found");
  res.json({ success: true, data: organization });
};

export const update: RequestHandler = async (req, res) => {
  const filter = organizationFilter(
    req.params.id,
    res.locals.tenantScope.organizationId,
  );
  const schema =
    req.currentUser?.role === UserRole.SUPER_ADMIN
      ? updateOrganization
      : updateTenantOrganization;
  const fields = schema.parse(req.body);
  if (!Object.keys(fields).length)
    throw new HttpError(400, "Provide at least one field to update");
  const organization = await Organization.findOneAndUpdate(
    filter,
    { $set: fields },
    { returnDocument: "after", runValidators: true },
  );
  if (!organization) throw new HttpError(404, "Organization not found");
  res.json({ success: true, data: organization });
};

export const setStatus: RequestHandler = async (req, res) => {
  const id = objectId.parse(req.params.id);
  const { isActive } = status.parse(req.body);
  const organization = await Organization.findByIdAndUpdate(
    id,
    { $set: { isActive } },
    { returnDocument: "before" },
  );
  if (!organization) throw new HttpError(404, "Organization not found");
  if (organization.isActive !== isActive) {
    await recordActivity(
      actorOf(req),
      isActive ? "organization.activated" : "organization.deactivated",
      { _id: organization._id, organizationId: organization._id },
    );
    publishChange("access", { organizationId: organization._id });
  }
  res.json({ success: true, data: { ...organization.toObject(), isActive } });
};

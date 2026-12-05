import { z } from "zod";
import { email, listQuery, name, phone } from "./validation";
import { resourceId } from "./project-validation";
import { approvalStatuses, approvalTypes } from "../models/approval.model";
import { assignmentStatuses } from "../models/contractor-assignment.model";
import { invoiceStatuses } from "../models/contractor-invoice.model";
import { movementTypes } from "../models/inventory-movement.model";
import { materialRequestStatuses } from "../models/material-request.model";

const date = z
  .union([z.iso.date(), z.iso.datetime({ offset: true })])
  .transform((value) => new Date(value));
const integer = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const positive = integer.min(1);
const description = z.string().trim().max(2000);
const reason = description.min(1, "A reason is required");
const key = z
  .string()
  .trim()
  .min(8)
  .max(100)
  .regex(/^[A-Za-z0-9_-]+$/, "Invalid idempotency key");
const token = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .toUpperCase()
  .regex(/^[A-Z0-9][A-Z0-9./_-]*$/);
export const emptyBody = z.strictObject({});
const { page, limit, search, order, status } = listQuery;
const paging = { page, limit, search, order };
const dates = { from: date.optional(), to: date.optional() };
const organizationId = resourceId.optional();
const projectId = resourceId.optional();
const contractorId = resourceId.optional();

const contractorFields = z.strictObject({
  companyName: name,
  contactPerson: name,
  email,
  phone,
  address: z.string().trim().max(300),
  specialization: name,
  description,
});
export const contractorCreate = contractorFields.extend({
  userId: resourceId,
  phone: phone.default(""),
  address: z.string().trim().max(300).default(""),
  description: description.default(""),
});
export const contractorUpdate = contractorFields
  .partial()
  .refine((input) => Object.keys(input).length > 0, "Provide a profile change");
export const activeUpdate = z.strictObject({ isActive: z.boolean() });
export const contractorList = z.strictObject({
  ...paging,
  status,
  organizationId,
  projectId,
  specialization: z.string().trim().max(120).optional(),
  sort: z
    .enum(["companyName", "contactPerson", "specialization", "createdAt"])
    .default("companyName"),
});

const assignmentFields = z.strictObject({
  title: name,
  description,
  phaseId: resourceId.nullable(),
  agreedAmountPaise: integer,
  startDate: date,
  expectedCompletionDate: date,
  status: z.enum(assignmentStatuses),
});
export const assignmentCreate = assignmentFields.omit({ status: true }).extend({
  projectId: resourceId,
  contractorId: resourceId,
  phaseId: resourceId.nullable().default(null),
  description: description.default(""),
});
export const assignmentUpdate = assignmentFields
  .partial()
  .refine(
    (input) => Object.keys(input).length > 0,
    "Provide an assignment change",
  );
export const assignmentList = z.strictObject({
  ...paging,
  organizationId,
  projectId,
  contractorId,
  status: z.enum(assignmentStatuses).optional(),
  sort: z
    .enum([
      "title",
      "startDate",
      "expectedCompletionDate",
      "progress",
      "createdAt",
    ])
    .default("title"),
});
export const progressCreate = z.strictObject({
  progress: z.number().int().min(0).max(100),
  description: reason,
});
export const progressList = z.strictObject({ page, limit });
export const invoiceCreate = z.strictObject({
  assignmentId: resourceId,
  invoiceNumber: token,
  description: description.default(""),
  amountPaise: positive,
});
export const invoiceList = z.strictObject({
  ...paging,
  ...dates,
  organizationId,
  projectId,
  contractorId,
  assignmentId: resourceId.optional(),
  status: z.enum(invoiceStatuses).optional(),
  sort: z
    .enum(["invoiceNumber", "amountPaise", "submittedAt", "status"])
    .default("submittedAt"),
});

const materialFields = z.strictObject({
  name,
  sku: token.max(60),
  category: name,
  unit: z.string().trim().min(1).max(40),
  reorderLevel: integer,
  unitCostPaise: integer,
  description,
});
export const materialCreate = materialFields.extend({
  stockQuantity: integer.default(0),
  reorderLevel: integer.default(0),
  unitCostPaise: integer.default(0),
  description: description.default(""),
});
export const materialUpdate = materialFields
  .partial()
  .refine(
    (input) => Object.keys(input).length > 0,
    "Provide a material change",
  );
export const materialList = z.strictObject({
  ...paging,
  status,
  organizationId,
  category: z.string().trim().max(120).optional(),
  lowStock: z.enum(["true", "false"]).optional(),
  sort: z
    .enum([
      "name",
      "sku",
      "category",
      "stockQuantity",
      "reservedQuantity",
      "reorderLevel",
      "createdAt",
    ])
    .default("name"),
});
export const stockAdjustment = z.strictObject({
  direction: z.enum(["in", "out"]),
  quantity: positive,
  reason,
  operationKey: key.optional(),
  type: z.enum(["adjustment"]).optional(),
});
export const movementList = z.strictObject({
  ...paging,
  ...dates,
  organizationId,
  projectId,
  type: z.enum(movementTypes).optional(),
  materialId: resourceId.optional(),
  sort: z.enum(["createdAt", "quantity", "type"]).default("createdAt"),
});

export const requestCreate = z.strictObject({
  projectId: resourceId,
  materialId: resourceId,
  quantity: positive,
  purpose: reason,
  requiredDate: date,
  idempotencyKey: key,
});
export const requestList = z.strictObject({
  ...paging,
  ...dates,
  organizationId,
  projectId,
  materialId: resourceId.optional(),
  requestedBy: resourceId.optional(),
  status: z.enum(materialRequestStatuses).optional(),
  sort: z
    .enum(["createdAt", "requiredDate", "quantity", "status"])
    .default("createdAt"),
});
export const requestCancel = z.strictObject({ reason: description.optional() });
export const requestConsume = z.strictObject({
  quantity: positive,
  reason: description.optional(),
  operationKey: key.optional(),
});
export const requestRelease = z.strictObject({ reason });
export const approvalList = z.strictObject({
  ...paging,
  ...dates,
  organizationId,
  projectId,
  requestedBy: resourceId.optional(),
  resourceId: resourceId.optional(),
  type: z.enum(approvalTypes).optional(),
  status: z.enum(approvalStatuses).optional(),
  history: z.literal("true").optional(),
  sort: z
    .enum(["requestedAt", "reviewedAt", "type", "status"])
    .default("requestedAt"),
});
export const approveInput = z.strictObject({
  comment: description.default(""),
});
export const rejectInput = z.strictObject({ comment: reason });
export const accountOptions = z.strictObject({ page, limit, search });

export function timeRange(from?: Date, to?: Date) {
  if (from && to && to < from) {
    throw new z.ZodError([
      {
        code: "custom",
        path: ["to"],
        message: "End date must be on or after the start date",
      },
    ]);
  }
  return from || to
    ? { ...(from && { $gte: from }), ...(to && { $lte: to }) }
    : undefined;
}

import { z } from "zod";
import {
  expenseCategories,
  expenseSources,
  manualCategories,
} from "../models/expense.model";
import { paymentMethods } from "../models/contractor-payment.model";
import { listQuery, objectId } from "./validation";
import { HttpError } from "../middleware/error.middleware";

export const paiseAmount = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER);
const businessDate = z.iso.date().transform((value) => new Date(value));
const idempotencyKey = z
  .string()
  .trim()
  .min(8)
  .max(100)
  .regex(/^[A-Za-z0-9_-]+$/);
const referenceNumber = z.string().trim().max(100).default("");
const range = { from: z.iso.date().optional(), to: z.iso.date().optional() };

export const financeScope = z.strictObject({
  organizationId: objectId.optional(),
  projectId: objectId.optional(),
});
export const manualExpenseInput = z.strictObject({
  projectId: objectId,
  category: z.enum(manualCategories),
  amountPaise: paiseAmount,
  description: z.string().trim().min(5).max(1000),
  expenseDate: businessDate,
  referenceNumber,
  idempotencyKey,
});
export const expenseVoidInput = z.strictObject({
  reason: z.string().trim().min(5).max(500),
});
export const paymentInput = z.strictObject({
  amountPaise: paiseAmount,
  paymentDate: businessDate,
  paymentMethod: z.enum(paymentMethods),
  referenceNumber,
  notes: z.string().trim().max(1000).default(""),
  idempotencyKey,
});
const list = {
  ...financeScope.shape,
  ...range,
  search: listQuery.search,
  page: listQuery.page,
  limit: listQuery.limit,
  order: listQuery.order.default("desc"),
};
export const expenseList = z.strictObject({
  ...list,
  category: z.enum(expenseCategories).optional(),
  sourceType: z.enum(expenseSources).optional(),
  status: z.enum(["recorded", "voided"]).optional(),
  sort: z
    .enum([
      "expenseDate",
      "amountPaise",
      "description",
      "category",
      "sourceType",
    ])
    .default("expenseDate"),
});
export const paymentList = z.strictObject({
  ...list,
  contractorId: objectId.optional(),
  sort: z
    .enum(["paymentDate", "amountPaise", "paymentMethod", "referenceNumber"])
    .default("paymentDate"),
});

export function financialDateRange(from?: string, to?: string) {
  if (from && to && from > to)
    throw new HttpError(400, "Start date must come before end date");
  return {
    ...(from ? { $gte: new Date(from) } : {}),
    ...(to ? { $lte: new Date(to + "T23:59:59.999Z") } : {}),
  };
}

import { z } from "zod";

export const objectId = z
  .string()
  .regex(/^[a-f\d]{24}$/i, "Invalid resource ID");
export const name = z.string().trim().min(1).max(120);
export const email = z.string().trim().max(254).toLowerCase().pipe(z.email());
export const phone = z.string().trim().max(40);
export const password = z
  .string()
  .min(12, "Use at least 12 characters")
  .regex(/[a-z]/, "Include a lowercase letter")
  .regex(/[A-Z]/, "Include an uppercase letter")
  .regex(/\d/, "Include a number")
  .refine(
    (value) => Buffer.byteLength(value) <= 72,
    "Password must be at most 72 UTF-8 bytes",
  );
export const status = z.strictObject({ isActive: z.boolean() });

export const listQuery = {
  search: z.string().trim().max(100).default(""),
  status: z.enum(["active", "inactive"]).optional(),
  page: z
    .string()
    .regex(/^[1-9]\d*$/)
    .transform(Number)
    .pipe(z.number().int().max(100000))
    .default(1),
  limit: z
    .string()
    .regex(/^[1-9]\d*$/)
    .transform(Number)
    .pipe(z.number().int().max(100))
    .default(10),
  order: z.enum(["asc", "desc"]).default("asc"),
};

export function searchPattern(search: string) {
  return new RegExp(search.replace(/[.*+?^$${}()|[\]\\]/g, "\\$&"), "i");
}

export function pageInfo(page: number, limit: number, total: number) {
  return { page, limit, total, totalPages: Math.ceil(total / limit) };
}

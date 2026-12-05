import "dotenv/config";
import { z } from "zod";

const environment = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  MONGODB_URI: z.string().regex(/^mongodb(?:\+srv)?:\/\/.+/),
  JWT_SECRET: z
    .string()
    .min(32)
    .refine((secret) => !secret.startsWith("replace-with-")),
  JWT_EXPIRES_IN_SECONDS: z.coerce
    .number()
    .int()
    .min(60)
    .max(86400)
    .default(28800),
  FRONTEND_ORIGIN: z.url().refine((value) => {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) && url.origin === value;
  }),
  UPLOAD_DIR: z.string().min(1).optional(),
  MAX_UPLOAD_SIZE: z.coerce
    .number()
    .int()
    .min(1)
    .max(10 * 1024 * 1024)
    .optional(),
  SEED_PASSWORD: z.string().optional(),
});

export type Environment = z.infer<typeof environment>;

export function readEnvironment(): Environment {
  const result = environment.safeParse(process.env);
  if (!result.success) {
    const fields = result.error.issues.map((issue) => issue.path.join("."));
    throw new Error(
      "Invalid environment configuration for " + fields.join(", "),
    );
  }
  return result.data;
}

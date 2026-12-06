import { createHash } from "node:crypto";
import { isIP } from "node:net";
import "dotenv/config";
import { z } from "zod";

// Reject the public value shipped in older environment examples.
const retiredSecretHash =
  "44db1cb4ba84ad476ddc275d776c130fe0c9705d926024ce9b83c10907d06726";

const environment = z
  .object({
    NODE_ENV: z
      .enum(["development", "test", "production"])
      .default("development"),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    MONGODB_URI: z.string().regex(/^mongodb(?:\+srv)?:\/\/.+/),
    JWT_SECRET: z
      .string()
      .min(32)
      .refine(
        (secret) =>
          !secret.startsWith("replace-with-") &&
          createHash("sha256").update(secret).digest("hex") !==
            retiredSecretHash,
      ),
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
    TRUSTED_PROXY_IPS: z
      .string()
      .trim()
      .transform((value) =>
        value ? value.split(",").map((ip) => ip.trim()) : [],
      )
      .pipe(z.array(z.string().refine((ip) => isIP(ip) !== 0)))
      .optional(),
    UPLOAD_DIR: z.string().min(1).optional(),
    MAX_UPLOAD_SIZE: z.coerce
      .number()
      .int()
      .min(1)
      .max(10 * 1024 * 1024)
      .optional(),
    SEED_PASSWORD: z.string().optional(),
  })
  .refine(
    (env) =>
      env.NODE_ENV !== "production" ||
      env.FRONTEND_ORIGIN.startsWith("https://"),
    { path: ["FRONTEND_ORIGIN"] },
  );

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

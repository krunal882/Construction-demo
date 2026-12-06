import mongoose from "mongoose";
import { connectDatabase } from "./config/database";
import { readEnvironment } from "./config/env";
import { seedDemoData } from "./seed-demo";
import { password } from "./utils/validation";

async function seed() {
  if (process.env.NODE_ENV === "production")
    throw new Error("Development seeding is disabled in production.");
  const env = readEnvironment();
  if (env.NODE_ENV !== "development")
    throw new Error("Set NODE_ENV to development to seed demo accounts.");
  const parsed = password.safeParse(env.SEED_PASSWORD);
  if (!parsed.success)
    throw new Error("Set SEED_PASSWORD to a valid development password.");

  await connectDatabase(env.MONGODB_URI);
  await seedDemoData(parsed.data, env);
  console.log("SiteTrack demo records are available.");
}

seed()
  .catch((error: unknown) => {
    if (
      error instanceof Error &&
      [
        "Invalid environment",
        "Development seeding",
        "Set NODE_ENV",
        "Set SEED_PASSWORD",
      ].some((prefix) => error.message.startsWith(prefix))
    ) {
      console.error(error.message);
    } else {
      console.error(
        "Seeding failed. Check the database connection and existing demo records.",
      );
    }
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());

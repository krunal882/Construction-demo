import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { resolve, join } from "node:path";
import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server-core";
import { connectDatabase } from "../src/config/database";

export async function startTestDatabase() {
  const cache = resolve("../.cache");
  await mkdir(cache, { recursive: true });
  const directory = await mkdtemp(join(cache, "test-db-"));
  const replica = new MongoMemoryReplSet({
    binary: { downloadDir: join(cache, "mongo-binaries"), version: "8.0.16" },
    instanceOpts: [{ dbPath: directory, launchTimeout: 60000 }],
    replSet: { count: 1, storageEngine: "wiredTiger" },
  });
  const close = async () => {
    await mongoose.disconnect();
    await replica.stop();
    await rm(directory, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 200,
    });
  };
  try {
    await replica.start();
    await connectDatabase(replica.getUri("sitetrack_test"));
    return close;
  } catch (error) {
    await close().catch((cleanupError: unknown) =>
      console.error(
        "Could not fully clean up the isolated test database",
        cleanupError,
      ),
    );
    throw error;
  }
}

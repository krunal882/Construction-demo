import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { resolve, join } from "node:path";
import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server-core";
import { connectDatabase } from "../src/config/database";

export async function startTestDatabase() {
  const cache = resolve("../.cache");
  await mkdir(cache, { recursive: true });
  const directory = await mkdtemp(join(cache, "test-db-"));
  let replica: MongoMemoryReplSet | undefined;
  const close = async () => {
    await mongoose.disconnect();
    await replica?.stop();
    await rm(directory, { recursive: true, force: true });
  };
  try {
    replica = await MongoMemoryReplSet.create({
      binary: { downloadDir: join(cache, "mongo-binaries"), version: "8.0.16" },
      instanceOpts: [{ dbPath: directory }],
      replSet: { count: 1, storageEngine: "wiredTiger" },
    });
    await connectDatabase(replica.getUri("sitetrack_test"));
    return close;
  } catch (error) {
    await close();
    throw error;
  }
}

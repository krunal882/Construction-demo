import mongoose from "mongoose";
import { createApp } from "./app";
import { connectDatabase } from "./config/database";
import { readEnvironment } from "./config/env";

async function start() {
  const env = readEnvironment();
  await connectDatabase(env.MONGODB_URI);
  const server = createApp(env).listen(env.PORT, () => {
    console.log("SiteTrack API listening on port", env.PORT);
  });

  server.once("error", async (error: NodeJS.ErrnoException) => {
    console.error("HTTP listener failed:", error.code);
    await mongoose.disconnect();
    process.exitCode = 1;
  });

  let stopping = false;
  function shutdown() {
    if (stopping) return;
    stopping = true;
    const timeout = setTimeout(() => server.closeAllConnections(), 8000);
    timeout.unref();
    server.close(async (error) => {
      clearTimeout(timeout);
      try {
        await mongoose.disconnect();
      } catch {
        process.exitCode = 1;
      }
      if (error) process.exitCode = 1;
    });
  }

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

start().catch(async (error: unknown) => {
  const message =
    error instanceof Error && error.message.startsWith("Invalid environment")
      ? error.message
      : "Could not initialize MongoDB. Check the connection and database indexes.";
  console.error(message);
  await mongoose.disconnect();
  process.exitCode = 1;
});

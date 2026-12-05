import { createServer } from "node:http";
import { attachRealtime } from "./services/realtime.service";
import { startDeadlineReminders } from "./services/notification.service";
import mongoose from "mongoose";
import { createApp } from "./app";
import { connectDatabase } from "./config/database";
import { readEnvironment } from "./config/env";

async function start() {
  const env = readEnvironment();
  await connectDatabase(env.MONGODB_URI);
  const server = createServer(createApp(env));
  const io = attachRealtime(server, env);
  const stopReminders = startDeadlineReminders();
  server.listen(env.PORT, () => {
    console.log("SiteTrack API listening on port", env.PORT);
  });

  server.once("error", async (error: NodeJS.ErrnoException) => {
    console.error("HTTP listener failed:", error.code);
    await stopReminders();
    await mongoose.disconnect();
    process.exitCode = 1;
  });

  let stopping = false;
  async function shutdown() {
    if (stopping) return;
    stopping = true;
    const timeout = setTimeout(() => server.closeAllConnections(), 8000);
    timeout.unref();
    try {
      await Promise.all([io.close(), stopReminders()]);
      await mongoose.disconnect();
    } catch {
      process.exitCode = 1;
    } finally {
      clearTimeout(timeout);
    }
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

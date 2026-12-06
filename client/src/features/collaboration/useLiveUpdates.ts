import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import axios from "axios";
import { useEffect, useState } from "react";
import { getData } from "../../api/client";
import { createLiveSocket, type LiveChange } from "../../api/realtime";
import { useAuth } from "../../context/AuthContext";
import type { User } from "../../types/api";

const liveGroups = [
  "projects",
  "tasks",
  "operations",
  "documents",
  "notifications",
  "activity",
  "finance",
  "dashboard",
];

function recover(client: QueryClient, reset = false) {
  const filters = {
    predicate: ({ queryKey }: { queryKey: readonly unknown[] }) =>
      liveGroups.includes(String(queryKey[0])) &&
      !(
        queryKey[0] === "tasks" &&
        client.isMutating({ mutationKey: ["tasks", "move"] })
      ),
  };
  return reset
    ? client.resetQueries(filters)
    : client.invalidateQueries(filters);
}

function refreshChange(client: QueryClient, event: LiveChange) {
  const invalidate = (...queryKey: string[]) =>
    void client.invalidateQueries({ queryKey });
  const operations = (...resources: string[]) => {
    for (const resource of resources) invalidate("operations", resource);
  };
  if (event.type === "task:comment-created") {
    if (event.id) invalidate("tasks", "comments", event.id);
    return;
  }
  if (event.type.startsWith("task:")) {
    if (!client.isMutating({ mutationKey: ["tasks", "move"] })) {
      invalidate("tasks", "list");
      invalidate("tasks", "board");
      if (event.id) invalidate("tasks", "detail", event.id);
    }
    invalidate("projects");
    invalidate("dashboard");
    if (event.type === "task:deleted") invalidate("documents");
    return;
  }
  switch (event.type) {
    case "project":
      invalidate("projects");
      invalidate("finance");
      invalidate("dashboard");
      break;
    case "notification":
    case "notification:created":
      invalidate("notifications");
      break;
    case "approval":
      invalidate("projects");
      invalidate("finance");
      invalidate("dashboard");
      invalidate("documents");
      operations(
        "/approvals",
        "approval",
        "/invoices",
        "invoice",
        "/material-requests",
      );
      break;
    case "inventory":
      invalidate("dashboard");
      operations(
        "/materials",
        "material",
        "/inventory-movements",
        "/material-requests",
      );
      break;
    case "operations":
      invalidate("dashboard");
      operations(
        "/contractors",
        "contractor",
        "/contractor-assignments",
        "/invoices",
        "invoice",
        "my-contractor",
      );
      break;
    case "document":
      invalidate("documents");
      break;
    case "finance":
      invalidate("finance");
      invalidate("dashboard");
      operations("/invoices", "invoice");
      break;
    case "activity":
      invalidate("activity");
      break;
  }
}

export function useLiveUpdates() {
  const { user, clearSession, updateUser } = useAuth();
  const id = user?.id;
  const client = useQueryClient();
  const [status, setStatus] = useState<
    "Connected" | "Reconnecting" | "Disconnected"
  >("Disconnected");
  const [notice, setNotice] = useState(false);
  useEffect(() => {
    if (!id) return;
    const socket = createLiveSocket();
    const controller = new AbortController();
    let lastNotice = 0;
    const revalidate = async () => {
      try {
        const current = await getData<User>("/auth/me", controller.signal);
        if (controller.signal.aborted) return;
        if (current.id !== id) clearSession();
        else updateUser(current);
      } catch (error) {
        if (
          !controller.signal.aborted &&
          axios.isAxiosError(error) &&
          error.response?.status === 401
        )
          clearSession();
      }
    };
    socket.on("connect", () => {
      setStatus("Connected");
      void recover(client);
      void revalidate();
    });
    socket.on("disconnect", () =>
      setStatus(socket.active ? "Reconnecting" : "Disconnected"),
    );
    socket.on("connect_error", () => {
      setStatus(socket.active ? "Reconnecting" : "Disconnected");
      if (!socket.active) void revalidate();
    });
    socket.on("session:expired", clearSession);
    socket.on("change", (event: LiveChange) => {
      if (event.type === "access") {
        void revalidate();
        void recover(client, true);
      } else {
        refreshChange(client, event);
      }
      if (
        event.type === "notification:created" &&
        Date.now() - lastNotice > 8000
      ) {
        lastNotice = Date.now();
        setNotice(true);
      }
    });
    socket.connect();
    return () => {
      controller.abort();
      socket.removeAllListeners();
      socket.disconnect();
    };
  }, [client, id, clearSession, updateUser]);
  return { status, notice, dismissNotice: () => setNotice(false) };
}

import { io } from "socket.io-client";

export type LiveChange = {
  type: string;
  id?: string;
  projectId?: string;
  version?: number;
};

export function createLiveSocket() {
  return io({
    path: "/api/socket.io",
    autoConnect: false,
    withCredentials: true,
  });
}

import axios from "axios";
import type { Success } from "../types/api";

export const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || "/api",
  withCredentials: true,
  timeout: 15000,
});

export function apiError(error: unknown) {
  if (axios.isAxiosError<{ message?: string }>(error)) {
    return (
      error.response?.data?.message || "Could not reach SiteTrack. Try again."
    );
  }
  return error instanceof Error
    ? error.message
    : "Something went wrong. Try again.";
}

export async function getData<T>(path: string, signal?: AbortSignal) {
  const { data } = await api.get<Success<T>>(path, { signal });
  return data.data;
}

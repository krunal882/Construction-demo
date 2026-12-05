import { api } from "./client";
import type { Paged, Success } from "../types/api";
import type { ListParams, Project, Task } from "../types/work";

export async function workList<T>(
  path: string,
  params: ListParams,
  signal?: AbortSignal,
) {
  return (await api.get<Paged<T>>(path, { params, signal })).data;
}

export function getProjects(params: ListParams, signal?: AbortSignal) {
  return workList<Project>("/projects", params, signal);
}

export function getTasks(params: ListParams, signal?: AbortSignal) {
  return workList<Task>("/tasks", params, signal);
}

export async function saveWork<T>(
  method: "post" | "patch",
  path: string,
  input: object,
) {
  return (await api[method]<Success<T>>(path, input)).data.data;
}

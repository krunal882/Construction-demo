import type { Role } from "./api";

export const projectStatuses = [
  "planned",
  "in_progress",
  "on_hold",
  "completed",
  "cancelled",
] as const;
export const taskStatuses = [
  "todo",
  "in_progress",
  "in_review",
  "done",
] as const;
export const priorities = ["low", "medium", "high", "urgent"] as const;
export type ProjectStatus = (typeof projectStatuses)[number];
export type TaskStatus = (typeof taskStatuses)[number];
export type Priority = (typeof priorities)[number];

export const taskStatusNames: Record<TaskStatus, string> = {
  todo: "To Do",
  in_progress: "In Progress",
  in_review: "In Review",
  done: "Done",
};

export type Project = {
  id: string;
  organizationId: string;
  organizationName?: string;
  name: string;
  description: string;
  location: string;
  budget?: number;
  startDate: string;
  expectedCompletionDate: string;
  status: ProjectStatus;
  projectManagers?: string[];
  taskCount?: number;
  completedTaskCount?: number;
  milestoneCount?: number;
  progress?: number;
};
export type Person = {
  id: string;
  name: string;
  role?: Role;
  isActive?: boolean;
};
export type Phase = {
  _id: string;
  name: string;
  description: string;
  startDate: string;
  endDate: string;
  order: number;
};
export type Milestone = {
  _id: string;
  title: string;
  description: string;
  phaseId: string;
  dueDate: string;
  status:
    "pending" | "in_progress" | "pending_approval" | "completed" | "rejected";
  delayed: boolean;
  submittedBy?: string;
  submittedAt: string | null;
  completedAt: string | null;
  approvalId?: string;
  approvalStatus?: string;
  reviewerComment?: string;
};
export type Dependency = { id: string; title: string; status: TaskStatus };
export type Task = {
  id: string;
  title: string;
  description: string;
  projectId: string;
  projectName: string;
  phaseId: string | null;
  phaseName?: string;
  milestoneId: string | null;
  milestoneTitle?: string;
  status: TaskStatus;
  priority: Priority;
  dueDate: string;
  assigneeIds: string[];
  assignees: Person[];
  dependencyIds: string[];
  dependencies: Dependency[];
  version: number;
  completedAt: string | null;
  blocked: boolean;
  overdue: boolean;
  canEdit: boolean;
  canChangeStatus: boolean;
  canComment: boolean;
};
export type TaskComment = {
  id: string;
  authorName: string;
  content: string;
  createdAt: string;
};
export type ListParams = Record<string, string | number | undefined>;

export function workLabel(value: string) {
  return value
    .replaceAll("_", " ")
    .replace(/^./, (letter) => letter.toUpperCase());
}

export function dateInput(value?: string) {
  return value?.slice(0, 10) ?? "";
}

const dateFormat = new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium",
  timeZone: "UTC",
});
export function workDate(value: string) {
  return dateFormat.format(new Date(value));
}

export function budgetText(value: number) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
  }).format(value / 100);
}

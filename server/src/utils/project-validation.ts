import { z } from "zod";
import { name, objectId, listQuery } from "./validation";
import { projectStatuses } from "../models/project.model";
import { taskPriorities, taskStatuses } from "../models/task.model";

const date = z
  .union([z.iso.date(), z.iso.datetime({ offset: true })])
  .transform((value) => new Date(value));
const description = z.string().trim().max(2000);
export const resourceId = objectId.transform((value) => value.toLowerCase());
const idList = z
  .array(resourceId)
  .max(100)
  .refine(
    (ids) => new Set(ids).size === ids.length,
    "Duplicate identifiers are not allowed",
  );
const ref = resourceId.nullable();
const version = z
  .number()
  .int()
  .min(1)
  .max(Number.MAX_SAFE_INTEGER - 1);

export const idParams = z.strictObject({ id: resourceId });
export const projectParams = z.strictObject({ projectId: resourceId });
export const taskParams = z.strictObject({ taskId: resourceId });
export const noQuery = z.strictObject({});
const { page, limit, order, search } = listQuery;
export const projectList = z.strictObject({
  page,
  limit,
  order,
  search,
  status: z.enum(projectStatuses).optional(),
  sort: z
    .enum([
      "name",
      "location",
      "status",
      "startDate",
      "expectedCompletionDate",
      "createdAt",
      "budget",
    ])
    .default("name"),
  organizationId: resourceId.optional(),
  assignedUserId: resourceId.optional(),
});
export const taskList = z.strictObject({
  page,
  limit,
  order,
  search,
  projectId: resourceId.optional(),
  phaseId: resourceId.optional(),
  milestoneId: resourceId.optional(),
  assigneeId: resourceId.optional(),
  status: z.enum(taskStatuses).optional(),
  priority: z.enum(taskPriorities).optional(),
  overdue: z.enum(["true", "false"]).optional(),
  sort: z
    .enum(["title", "priority", "status", "dueDate", "createdAt", "updatedAt"])
    .default("dueDate"),
});
export const lookupQuery = z.strictObject({ page, limit, search });

const project = z.strictObject({
  name,
  location: z.string().trim().min(1).max(180),
  description,
  budget: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  startDate: date,
  expectedCompletionDate: date,
  status: z.enum(projectStatuses),
});
export const projectCreate = project.extend({
  description: description.default(""),
  status: z.enum(projectStatuses).default("planned"),
  teamMembers: idList.default([]),
});
export const projectUpdate = project
  .partial()
  .refine(
    (fields) => Object.keys(fields).length > 0,
    "Provide a project change",
  );
export const teamUpdate = z.strictObject({ teamMembers: idList });

const phase = z.strictObject({
  name,
  description,
  startDate: date,
  endDate: date,
  order: z.number().int().min(0).max(10000),
});
export const phaseCreate = phase.extend({
  description: description.default(""),
  order: z.number().int().min(0).max(10000).default(0),
});
export const phaseUpdate = phase
  .partial()
  .refine((fields) => Object.keys(fields).length > 0, "Provide a phase change");

const milestone = z.strictObject({
  phaseId: resourceId,
  title: name,
  description,
  dueDate: date,
  status: z.enum(["pending", "in_progress"]),
});
export const milestoneCreate = milestone.extend({
  description: description.default(""),
  status: z.enum(["pending", "in_progress"]).default("pending"),
});
export const milestoneUpdate = milestone
  .partial()
  .refine(
    (fields) => Object.keys(fields).length > 0,
    "Provide a milestone change",
  );

const task = z.strictObject({
  title: name,
  description,
  dueDate: date,
  phaseId: ref,
  milestoneId: ref,
  priority: z.enum(taskPriorities),
  assigneeIds: idList,
  dependencyIds: idList,
  status: z.enum(taskStatuses),
});
export const taskCreate = task.extend({
  projectId: resourceId,
  description: description.default(""),
  phaseId: ref.default(null),
  milestoneId: ref.default(null),
  priority: z.enum(taskPriorities).default("medium"),
  status: z.enum(taskStatuses).default("todo"),
  assigneeIds: idList.default([]),
  dependencyIds: idList.default([]),
});
export const taskUpdate = task
  .partial()
  .extend({ version })
  .refine((fields) => Object.keys(fields).length > 1, "Provide a task change");
export const taskStatusUpdate = z.strictObject({
  version,
  status: z.enum(taskStatuses),
});
export const deleteTaskQuery = z.strictObject({
  version: z
    .string()
    .regex(/^[1-9]\d*$/)
    .transform(Number)
    .pipe(version)
    .optional(),
});
export const commentList = z.strictObject({ page, limit });
export const commentCreate = z.strictObject({
  content: z.string().trim().min(1).max(2000),
});

export function todayUtc() {
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  return today;
}

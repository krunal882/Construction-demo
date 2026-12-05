import { Document } from "../models/document.model";
import { recordActivity } from "./activity.service";
import { notifyAssignees, publishNotifications } from "./notification.service";
import { publishChange } from "./realtime.service";
import type { ClientSession, Types } from "mongoose";
import type { z } from "zod";
import { HttpError } from "../middleware/error.middleware";
import { Milestone } from "../models/milestone.model";
import { Phase } from "../models/phase.model";
import { Task, type TaskFields } from "../models/task.model";
import { TaskComment } from "../models/task-comment.model";
import { User } from "../models/user.model";
import { UserRole } from "../types/auth";
import { taskCreate, taskUpdate } from "../utils/project-validation";
import {
  canChangeTaskStatus,
  canManageTasks,
  contractorTaskScope,
  requireProject,
  teamRoles,
  tenantId,
  withProjectWrite,
  workScope,
  type ProjectActor,
  type ProjectDocument,
  type WorkScope,
} from "./project-access.service";

type TaskDocument = InstanceType<typeof Task>;
const conflict = () =>
  new HttpError(409, "This task changed. Refresh it and try again.");

export async function requireTask(actor: ProjectActor, id: string) {
  const tenant =
    actor.role === UserRole.SUPER_ADMIN
      ? {}
      : { organizationId: tenantId(actor) };
  const task = await Task.findOne({
    _id: id,
    ...tenant,
    ...contractorTaskScope(actor),
  });
  if (!task) throw new HttpError(404, "Task not found");
  const project = await requireProject(actor, task.projectId);
  if (!task.organizationId.equals(project.organizationId))
    throw new HttpError(404, "Task not found");
  return { task, project };
}

async function validateAssignees(
  actor: ProjectActor,
  project: ProjectDocument,
  ids: string[],
  session: ClientSession,
) {
  if (
    actor.role === UserRole.SITE_ENGINEER &&
    ids.some((id) => id !== actor.id)
  ) {
    throw new HttpError(
      403,
      "Site Engineers can assign new tasks only to themselves",
    );
  }
  if (
    ids.some(
      (id) => !project.teamMembers.some((memberId) => memberId.equals(id)),
    )
  ) {
    throw new HttpError(400, "Choose active users assigned to this project");
  }
  const count = await User.countDocuments({
    _id: { $in: ids },
    organizationId: project.organizationId,
    role: { $in: teamRoles },
    isActive: true,
  }).session(session);
  if (count !== ids.length)
    throw new HttpError(400, "Choose active users assigned to this project");
}

async function validateTaskLinks(
  scope: WorkScope,
  phaseId: string | null,
  milestoneId: string | null,
  session: ClientSession,
) {
  if (
    phaseId &&
    !(await Phase.exists({ ...scope, _id: phaseId }).session(session))
  ) {
    throw new HttpError(400, "Choose a phase from this project");
  }
  if (!milestoneId) return phaseId;
  const milestone = await Milestone.findOne({ ...scope, _id: milestoneId })
    .select("phaseId")
    .session(session);
  if (!milestone)
    throw new HttpError(400, "Choose a milestone from this project");
  if (phaseId && !milestone.phaseId.equals(phaseId))
    throw new HttpError(400, "The milestone must belong to the selected phase");
  return phaseId ?? milestone.phaseId.toString();
}

async function validateDependencies(
  scope: WorkScope,
  taskId: string,
  dependencies: string[],
  session: ClientSession,
) {
  if (dependencies.includes(taskId))
    throw new HttpError(400, "A task cannot depend on itself");
  if (!dependencies.length) return;
  const tasks = await Task.find(scope)
    .select("dependencyIds")
    .session(session)
    .lean();
  const graph = new Map(
    tasks.map((task) => [task._id.toString(), task.dependencyIds.map(String)]),
  );
  if (dependencies.some((id) => !graph.has(id)))
    throw new HttpError(400, "Dependencies must belong to this project");
  const visited = new Set<string>();
  const pending = [...dependencies];
  while (pending.length) {
    const id = pending.pop()!;
    if (id === taskId)
      throw new HttpError(
        409,
        "This change would create a circular dependency",
      );
    if (visited.has(id)) continue;
    visited.add(id);
    pending.push(...(graph.get(id) ?? []));
  }
}

async function validateStatus(
  scope: WorkScope,
  task: TaskDocument | null,
  nextStatus: TaskFields["status"],
  dependencies: (string | Types.ObjectId)[],
  session: ClientSession,
) {
  if (nextStatus === "done" && dependencies.length) {
    const complete = await Task.countDocuments({
      ...scope,
      _id: { $in: dependencies },
      status: "done",
    }).session(session);
    if (complete !== dependencies.length)
      throw new HttpError(
        409,
        "Complete every prerequisite before marking this task done",
      );
  }
  if (
    task?.status === "done" &&
    nextStatus !== "done" &&
    (await Task.exists({
      ...scope,
      dependencyIds: task._id,
      status: "done",
    }).session(session))
  ) {
    throw new HttpError(
      409,
      "A completed dependent task still requires this prerequisite",
    );
  }
}

export async function createProjectTask(
  actor: ProjectActor,
  input: z.infer<typeof taskCreate>,
) {
  if (actor.role === UserRole.SITE_ENGINEER && input.status !== "todo") {
    throw new HttpError(403, "Site Engineers must create tasks in To Do");
  }
  const { created, notified } = await withProjectWrite(
    actor,
    input.projectId,
    async (project, session) => {
      const scope = workScope(project);
      const task = new Task({ ...input, ...scope, createdBy: actor._id });
      await validateAssignees(actor, project, input.assigneeIds, session);
      const phaseId = await validateTaskLinks(
        scope,
        input.phaseId,
        input.milestoneId,
        session,
      );
      await validateDependencies(scope, task.id, input.dependencyIds, session);
      await validateStatus(
        scope,
        null,
        input.status,
        input.dependencyIds,
        session,
      );
      task.set({
        phaseId,
        completedAt: input.status === "done" ? new Date() : null,
      });
      await task.save({ session });
      await recordActivity(actor, "task.created", task, session);
      const notified = await notifyAssignees(task, [], session);
      return { created: task, notified };
    },
  );
  publishChange("task:created", created);
  publishChange("activity", {
    organizationId: created.organizationId,
    projectId: created.projectId,
    resourceType: "task",
  });
  publishNotifications(created, notified);
  return created;
}

export async function updateProjectTask(
  actor: ProjectActor,
  id: string,
  input: z.infer<typeof taskUpdate>,
  statusOnly = false,
) {
  const { project } = await requireTask(actor, id);
  const { updated, removed, notified } = await withProjectWrite(
    actor,
    project._id,
    async (currentProject, session) => {
      const scope = workScope(currentProject);
      const filter = { ...scope, _id: id, ...contractorTaskScope(actor) };
      const task = await Task.findOne(filter).session(session);
      if (!task) throw new HttpError(404, "Task not found");
      if (
        statusOnly
          ? !canChangeTaskStatus(actor, task.assigneeIds)
          : !canManageTasks(actor)
      ) {
        throw new HttpError(403, "You cannot change this task");
      }
      const { version, ...fields } = input;
      if (task.version !== version) throw conflict();
      if (fields.assigneeIds)
        await validateAssignees(
          actor,
          currentProject,
          fields.assigneeIds,
          session,
        );
      if (fields.phaseId !== undefined || fields.milestoneId !== undefined) {
        fields.phaseId = await validateTaskLinks(
          scope,
          fields.phaseId === undefined
            ? (task.phaseId?.toString() ?? null)
            : fields.phaseId,
          fields.milestoneId === undefined
            ? (task.milestoneId?.toString() ?? null)
            : fields.milestoneId,
          session,
        );
      }
      if (fields.dependencyIds)
        await validateDependencies(
          scope,
          task.id,
          fields.dependencyIds,
          session,
        );
      const nextStatus = fields.status ?? task.status;
      if (fields.status !== undefined || fields.dependencyIds !== undefined) {
        await validateStatus(
          scope,
          task,
          nextStatus,
          fields.dependencyIds ?? task.dependencyIds,
          session,
        );
      }
      const completedAt =
        nextStatus === "done" ? (task.completedAt ?? new Date()) : null;
      const updated = await Task.findOneAndUpdate(
        { ...filter, version },
        { $set: { ...fields, completedAt }, $inc: { version: 1 } },
        { returnDocument: "after", session, runValidators: true },
      );
      if (!updated) throw conflict();
      const removed = task.assigneeIds.filter(
        (previous) => !updated.assigneeIds.some((id) => id.equals(previous)),
      );
      const added = updated.assigneeIds.filter(
        (id) => !task.assigneeIds.some((previous) => previous.equals(id)),
      );
      if (removed.length || added.length) {
        await recordActivity(
          actor,
          "task.assignment_changed",
          updated,
          session,
        );
      }
      if (nextStatus !== task.status)
        await recordActivity(actor, "task.status_changed", updated, session);
      else if (!removed.length && !added.length)
        await recordActivity(actor, "task.updated", updated, session);
      const notified = added.length
        ? await notifyAssignees(updated, task.assigneeIds, session)
        : [];
      return { updated, removed, notified };
    },
  );
  publishChange("task:updated", updated);
  publishChange("activity", {
    organizationId: updated.organizationId,
    projectId: updated.projectId,
    resourceType: "task",
  });
  for (const userId of removed)
    publishChange("access", { organizationId: updated.organizationId, userId });
  publishNotifications(updated, notified);
  return updated;
}

export async function deleteProjectTask(
  actor: ProjectActor,
  id: string,
  expectedVersion?: number,
) {
  const { project } = await requireTask(actor, id);
  const { deleted, attachments } = await withProjectWrite(
    actor,
    project._id,
    async (currentProject, session) => {
      const scope = workScope(currentProject);
      const task = await Task.findOne({ ...scope, _id: id }).session(session);
      if (!task) throw new HttpError(404, "Task not found");
      if (expectedVersion !== undefined && expectedVersion !== task.version)
        throw conflict();
      if (
        await Task.exists({ ...scope, dependencyIds: task._id }).session(
          session,
        )
      ) {
        throw new HttpError(
          409,
          "Remove dependent task references before deleting this task",
        );
      }
      await TaskComment.deleteMany({ ...scope, taskId: task._id }).session(
        session,
      );
      const result = await Task.deleteOne({
        ...scope,
        _id: id,
        version: task.version,
      }).session(session);
      if (!result.deletedCount) throw conflict();
      const attachmentFilter = {
        ...scope,
        resourceType: "task" as const,
        resourceId: task._id,
      };
      const attachments = await Document.find(attachmentFilter)
        .select("+storedName")
        .session(session);
      await Document.deleteMany(attachmentFilter).session(session);
      await recordActivity(actor, "task.deleted", task, session);
      for (const attachment of attachments)
        await recordActivity(actor, "document.deleted", attachment, session);
      return { deleted: task, attachments };
    },
  );
  publishChange("task:deleted", deleted);
  publishChange("activity", {
    organizationId: deleted.organizationId,
    projectId: deleted.projectId,
    resourceType: "task",
  });
  for (const userId of deleted.assigneeIds)
    publishChange("access", { organizationId: deleted.organizationId, userId });
  return attachments.map((attachment) => attachment.storedName);
}

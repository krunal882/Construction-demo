import type { Environment } from "../config/env";
import { removeUpload } from "../services/document-storage.service";
import { recordActivity } from "../services/activity.service";
import { publishChange } from "../services/realtime.service";
import type { RequestHandler } from "express";
import { HttpError } from "../middleware/error.middleware";
import { Milestone } from "../models/milestone.model";
import { Phase } from "../models/phase.model";
import { Project } from "../models/project.model";
import { Task } from "../models/task.model";
import { TaskComment } from "../models/task-comment.model";
import { User } from "../models/user.model";
import {
  actorOf,
  canChangeTaskStatus,
  canManageTasks,
  contractorTaskScope,
  projectScope,
  requireProject,
  tenantId,
  withProjectWrite,
  workScope,
  type ProjectActor,
  type ProjectDocument,
} from "../services/project-access.service";
import {
  createProjectTask,
  deleteProjectTask,
  requireTask,
  updateProjectTask,
} from "../services/task.service";
import { UserRole } from "../types/auth";
import {
  commentCreate,
  commentList,
  deleteTaskQuery,
  idParams,
  lookupQuery,
  noQuery,
  resourceId,
  taskCreate,
  taskList,
  taskParams,
  taskStatusUpdate,
  taskUpdate,
  todayUtc,
} from "../utils/project-validation";
import { pageInfo, searchPattern } from "../utils/validation";

async function visibleTaskScope(
  actor: ProjectActor,
  project?: ProjectDocument,
) {
  if (project) return workScope(project);
  if (actor.role === UserRole.SUPER_ADMIN) return {};
  const organizationId = tenantId(actor);
  if (actor.role === UserRole.ORGANIZATION_ADMIN) return { organizationId };
  const projects = await Project.find(projectScope(actor)).select("_id").lean();
  return { organizationId, projectId: { $in: projects.map(({ _id }) => _id) } };
}

async function presentTasks(
  actor: ProjectActor,
  tasks: InstanceType<typeof Task>[],
) {
  if (!tasks.length) return [];
  const contractor = actor.role === UserRole.CONTRACTOR;
  const today = todayUtc();
  const projectIds = tasks.map((task) => task.projectId);
  const organizationIds = tasks.map((task) => task.organizationId);
  const scope = {
    $or: tasks.map(({ organizationId, projectId }) => ({
      organizationId,
      projectId,
    })),
  };
  const [projects, assignees, dependencies, phases, milestones] =
    await Promise.all([
      Project.find({ _id: { $in: projectIds }, ...projectScope(actor) })
        .select("name organizationId")
        .lean(),
      User.find({
        organizationId: { $in: organizationIds },
        _id: {
          $in: contractor
            ? [actor._id]
            : tasks.flatMap((task) => task.assigneeIds),
        },
      })
        .select("name organizationId")
        .lean(),
      Task.find({
        ...scope,
        _id: { $in: tasks.flatMap((task) => task.dependencyIds) },
      })
        .select("title status assigneeIds projectId organizationId")
        .lean(),
      contractor
        ? []
        : Phase.find({
            ...scope,
            _id: {
              $in: tasks.flatMap((task) =>
                task.phaseId ? [task.phaseId] : [],
              ),
            },
          })
            .select("name")
            .lean(),
      contractor
        ? []
        : Milestone.find({
            ...scope,
            _id: {
              $in: tasks.flatMap((task) =>
                task.milestoneId ? [task.milestoneId] : [],
              ),
            },
          })
            .select("title")
            .lean(),
    ]);
  const projectMap = new Map(
    projects.map((project) => [String(project._id), project]),
  );
  const assigneeMap = new Map(
    assignees.map((user) => [String(user._id), user]),
  );
  const dependencyMap = new Map(
    dependencies.map((task) => [String(task._id), task]),
  );
  const phaseMap = new Map(
    phases.map((phase) => [String(phase._id), phase.name]),
  );
  const milestoneMap = new Map(
    milestones.map((milestone) => [String(milestone._id), milestone.title]),
  );

  return tasks.flatMap((task) => {
    const project = projectMap.get(String(task.projectId));
    if (!project?.organizationId.equals(task.organizationId)) return [];
    const related = task.dependencyIds.map((id) =>
      dependencyMap.get(String(id)),
    );
    const visible = related.flatMap((dependency) => {
      if (
        !dependency ||
        !dependency.projectId.equals(task.projectId) ||
        (contractor &&
          !dependency.assigneeIds.some((id) => id.equals(actor._id)))
      )
        return [];
      return [
        {
          id: String(dependency._id),
          title: dependency.title,
          status: dependency.status,
        },
      ];
    });
    const visibleAssignees = task.assigneeIds.flatMap((id) => {
      const user = assigneeMap.get(String(id));
      return user?.organizationId?.equals(task.organizationId)
        ? [{ id: String(id), name: user.name }]
        : [];
    });
    return [
      {
        id: task.id as string,
        projectId: String(task.projectId),
        projectName: project.name,
        title: task.title,
        description: task.description,
        status: task.status,
        priority: task.priority,
        phaseId: contractor ? null : (task.phaseId?.toString() ?? null),
        phaseName: phaseMap.get(String(task.phaseId)),
        milestoneId: contractor ? null : (task.milestoneId?.toString() ?? null),
        milestoneTitle: milestoneMap.get(String(task.milestoneId)),
        assigneeIds: contractor
          ? visibleAssignees.map((user) => user.id)
          : task.assigneeIds.map(String),
        assignees: visibleAssignees,
        dependencyIds: contractor
          ? visible.map((dependency) => dependency.id)
          : task.dependencyIds.map(String),
        dependencies: visible,
        blocked: related.some((dependency) => dependency?.status !== "done"),
        overdue: task.status !== "done" && task.dueDate < today,
        dueDate: task.dueDate,
        completedAt: task.completedAt,
        version: task.version,
        createdAt: task.createdAt,
        updatedAt: task.updatedAt,
        canEdit: canManageTasks(actor),
        canChangeStatus: canChangeTaskStatus(actor, task.assigneeIds),
        canComment: actor.role !== UserRole.SUPER_ADMIN,
      },
    ];
  });
}

export const listTasks: RequestHandler = async (req, res) => {
  const actor = actorOf(req);
  const input = taskList.parse(req.query);
  const tenant =
    actor.role === UserRole.SUPER_ADMIN
      ? {}
      : { organizationId: tenantId(actor) };
  if (
    actor.role === UserRole.CONTRACTOR &&
    (input.phaseId ||
      input.milestoneId ||
      (input.assigneeId && input.assigneeId !== actor.id))
  ) {
    throw new HttpError(403, "You can filter only your own assigned tasks");
  }

  let project = input.projectId
    ? await requireProject(actor, input.projectId)
    : undefined;
  if (input.phaseId) {
    const phase = await Phase.findOne({
      ...tenant,
      _id: input.phaseId,
      ...(project && workScope(project)),
    }).select("projectId");
    if (!phase) throw new HttpError(404, "Phase not found");
    project ??= await requireProject(actor, phase.projectId);
  }
  if (input.milestoneId) {
    const milestone = await Milestone.findOne({
      ...tenant,
      _id: input.milestoneId,
      ...(project && workScope(project)),
      ...(input.phaseId && { phaseId: input.phaseId }),
    }).select("projectId");
    if (!milestone) throw new HttpError(404, "Milestone not found");
    project ??= await requireProject(actor, milestone.projectId);
  }

  const today = todayUtc();
  const filter = {
    ...(await visibleTaskScope(actor, project)),
    ...(input.phaseId && { phaseId: input.phaseId }),
    ...(input.milestoneId && { milestoneId: input.milestoneId }),
    ...(input.assigneeId && { assigneeIds: input.assigneeId }),
    ...contractorTaskScope(actor),
    ...(input.status && { status: input.status }),
    ...(input.priority && { priority: input.priority }),
    ...(input.search && { title: searchPattern(input.search) }),
    ...(input.overdue && {
      $and: [
        input.overdue === "true"
          ? { dueDate: { $lt: today }, status: { $ne: "done" as const } }
          : {
              $or: [{ dueDate: { $gte: today } }, { status: "done" as const }],
            },
      ],
    }),
  };
  const [tasks, total] = await Promise.all([
    Task.find(filter)
      .sort({ [input.sort]: input.order, _id: 1 })
      .skip((input.page - 1) * input.limit)
      .limit(input.limit),
    Task.countDocuments(filter),
  ]);
  res.json({
    success: true,
    data: await presentTasks(actor, tasks),
    pagination: pageInfo(input.page, input.limit, total),
  });
};

const assigneeLookupQuery = lookupQuery.extend({
  projectId: resourceId.optional(),
});

export const listAssigneeOptions: RequestHandler = async (req, res) => {
  const actor = actorOf(req);
  const { page, limit, search, projectId } = assigneeLookupQuery.parse(
    req.query,
  );
  const project = projectId
    ? await requireProject(actor, projectId)
    : undefined;
  const scope = await visibleTaskScope(actor, project);
  const ids = await Task.distinct("assigneeIds", scope);
  const filter = {
    _id: { $in: ids.map(String) },
    ...(scope.organizationId && { organizationId: scope.organizationId }),
    ...(search && { name: searchPattern(search) }),
  };
  const [users, total] = await Promise.all([
    User.find(filter)
      .select("name")
      .lean()
      .sort({ name: 1, _id: 1 })
      .skip((page - 1) * limit)
      .limit(limit),
    User.countDocuments(filter),
  ]);
  res.json({
    success: true,
    data: users.map((user) => ({ id: String(user._id), name: user.name })),
    pagination: pageInfo(page, limit, total),
  });
};

export const getTask: RequestHandler = async (req, res) => {
  const { id } = idParams.parse(req.params);
  noQuery.parse(req.query);
  const actor = actorOf(req);
  const { task } = await requireTask(actor, id);
  const [data] = await presentTasks(actor, [task]);
  if (!data) throw new HttpError(404, "Task not found");
  res.json({ success: true, data });
};

export const createTask: RequestHandler = async (req, res) => {
  noQuery.parse(req.query);
  const actor = actorOf(req);
  const task = await createProjectTask(actor, taskCreate.parse(req.body));
  const [data] = await presentTasks(actor, [task]);
  res.status(201).json({ success: true, data });
};

export const updateTask: RequestHandler = async (req, res) => {
  const { id } = idParams.parse(req.params);
  noQuery.parse(req.query);
  const actor = actorOf(req);
  const task = await updateProjectTask(actor, id, taskUpdate.parse(req.body));
  const [data] = await presentTasks(actor, [task]);
  res.json({ success: true, data });
};

export const updateTaskStatus: RequestHandler = async (req, res) => {
  const { id } = idParams.parse(req.params);
  noQuery.parse(req.query);
  const actor = actorOf(req);
  const task = await updateProjectTask(
    actor,
    id,
    taskStatusUpdate.parse(req.body),
    true,
  );
  const [data] = await presentTasks(actor, [task]);
  res.json({ success: true, data });
};

export function deleteTask(env: Environment): RequestHandler {
  return async (req, res) => {
    const { id } = idParams.parse(req.params);
    const { version } = deleteTaskQuery.parse(req.query);
    const storedNames = await deleteProjectTask(actorOf(req), id, version);
    await Promise.all(storedNames.map((name) => removeUpload(env, name)));
    res.json({ success: true, data: null });
  };
}

export const listComments: RequestHandler = async (req, res) => {
  const { taskId } = taskParams.parse(req.params);
  const { page, limit } = commentList.parse(req.query);
  const { task, project } = await requireTask(actorOf(req), taskId);
  const filter = { ...workScope(project), taskId: task._id };
  const [comments, total] = await Promise.all([
    TaskComment.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    TaskComment.countDocuments(filter),
  ]);
  const authors = await User.find({
    organizationId: project.organizationId,
    _id: { $in: comments.map((comment) => comment.authorId) },
  })
    .select("name")
    .lean();
  const names = new Map(
    authors.map((author) => [String(author._id), author.name]),
  );
  res.json({
    success: true,
    data: comments.map((comment) => ({
      id: comment.id,
      content: comment.content,
      authorName: names.get(String(comment.authorId)) ?? "Former user",
      createdAt: comment.createdAt,
    })),
    pagination: pageInfo(page, limit, total),
  });
};

export const createComment: RequestHandler = async (req, res) => {
  const { taskId } = taskParams.parse(req.params);
  noQuery.parse(req.query);
  const { content } = commentCreate.parse(req.body);
  const actor = actorOf(req);
  const { project } = await requireTask(actor, taskId);
  const comment = await withProjectWrite(
    actor,
    project._id,
    async (currentProject, session) => {
      const scope = workScope(currentProject);
      const task = await Task.findOne({
        ...scope,
        _id: taskId,
        ...contractorTaskScope(actor),
      })
        .select("_id")
        .session(session);
      if (!task) throw new HttpError(404, "Task not found");
      const created = await new TaskComment({
        ...scope,
        taskId: task._id,
        authorId: actor._id,
        content,
      }).save({ session });
      await recordActivity(
        actor,
        "task.comment_created",
        { ...scope, _id: task._id },
        session,
      );
      return created;
    },
  );
  const scope = workScope(project);
  publishChange("task:comment-created", { ...scope, _id: comment.taskId });
  publishChange("activity", { ...scope, resourceType: "task" });
  res.status(201).json({
    success: true,
    data: {
      id: comment.id,
      content,
      authorName: actor.name,
      createdAt: comment.createdAt,
    },
  });
};

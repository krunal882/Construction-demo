import mongoose from "mongoose";
import { recordActivity } from "../services/activity.service";
import {
  notifyProject,
  publishNotifications,
} from "../services/notification.service";
import { publishChange } from "../services/realtime.service";
import type { RequestHandler } from "express";
import { checkContractorTeamRemoval } from "../services/contractor.service";
import type { ClientSession, Types } from "mongoose";
import { HttpError } from "../middleware/error.middleware";
import { Milestone } from "../models/milestone.model";
import { Organization } from "../models/organization.model";
import { Project } from "../models/project.model";
import { Task } from "../models/task.model";
import { User } from "../models/user.model";
import {
  actorOf,
  canViewBudget,
  forbidContractor,
  projectScope,
  requireProject,
  teamRoles,
  tenantId,
  withProjectWrite,
  workScope,
  type ProjectActor,
  type ProjectDocument,
} from "../services/project-access.service";
import { UserRole } from "../types/auth";
import {
  idParams,
  lookupQuery,
  noQuery,
  projectCreate,
  projectList,
  projectParams,
  projectUpdate,
  teamUpdate,
} from "../utils/project-validation";
import { pageInfo, searchPattern } from "../utils/validation";

async function validateTeam(
  organizationId: Types.ObjectId,
  ids: string[],
  session?: ClientSession,
) {
  if (!ids.length) return;
  const query = User.countDocuments({
    organizationId,
    _id: { $in: ids },
    role: { $in: teamRoles },
    isActive: true,
  });
  if (session) query.session(session);
  if ((await query) !== ids.length)
    throw new HttpError(
      400,
      "Choose active team members from this organization",
    );
}

function validateDates(startDate: Date, completionDate: Date) {
  if (completionDate < startDate)
    throw new HttpError(
      400,
      "Expected completion must be on or after the start date",
    );
}

async function projectSummaries(
  actor: ProjectActor,
  projects: ProjectDocument[],
) {
  const summaries = projects.map((project) => ({
    id: project.id as string,
    organizationId: project.organizationId.toString(),
    name: project.name,
    description: project.description,
    location: project.location,
    startDate: project.startDate,
    expectedCompletionDate: project.expectedCompletionDate,
    status: project.status,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
    ...(canViewBudget(actor) && { budget: project.budget }),
  }));
  if (!projects.length || actor.role === UserRole.CONTRACTOR) return summaries;
  const scope = { $or: projects.map(workScope) };
  const [taskCounts, milestoneCounts, managers, organizations] =
    await Promise.all([
      Task.aggregate<{ _id: Types.ObjectId; total: number; complete: number }>([
        { $match: scope },
        {
          $group: {
            _id: "$projectId",
            total: { $sum: 1 },
            complete: { $sum: { $cond: [{ $eq: ["$status", "done"] }, 1, 0] } },
          },
        },
      ]),
      Milestone.aggregate<{ _id: Types.ObjectId; total: number }>([
        { $match: scope },
        { $group: { _id: "$projectId", total: { $sum: 1 } } },
      ]),
      User.find({
        _id: { $in: projects.flatMap((project) => project.teamMembers) },
        role: UserRole.PROJECT_MANAGER,
        organizationId: {
          $in: projects.map((project) => project.organizationId),
        },
      })
        .select("name organizationId")
        .lean(),
      actor.role === UserRole.SUPER_ADMIN
        ? Organization.find({
            _id: { $in: projects.map((project) => project.organizationId) },
          })
            .select("name")
            .lean()
        : [],
    ]);
  const byProject = new Map(taskCounts.map((row) => [String(row._id), row]));
  const milestones = new Map(
    milestoneCounts.map((row) => [String(row._id), row.total]),
  );
  const managersById = new Map(
    managers.map((manager) => [String(manager._id), manager]),
  );
  const orgNames = new Map(
    organizations.map((organization) => [
      String(organization._id),
      organization.name,
    ]),
  );
  return summaries.map((summary, index) => {
    const counts = byProject.get(summary.id);
    return {
      ...summary,
      organizationName: orgNames.get(summary.organizationId),
      projectManagers: projects[index].teamMembers.flatMap((id) => {
        const manager = managersById.get(String(id));
        return manager?.organizationId?.equals(projects[index].organizationId)
          ? [manager.name]
          : [];
      }),
      taskCount: counts?.total ?? 0,
      completedTaskCount: counts?.complete ?? 0,
      milestoneCount: milestones.get(summary.id) ?? 0,
      progress: counts?.total
        ? Math.round((counts.complete * 100) / counts.total)
        : 0,
    };
  });
}

export const listProjects: RequestHandler = async (req, res) => {
  const actor = actorOf(req);
  const input = projectList.parse(req.query);
  if (input.organizationId && actor.role !== UserRole.SUPER_ADMIN)
    throw new HttpError(403, "Only the Super Admin can filter by organization");
  if (
    input.assignedUserId &&
    ![UserRole.SUPER_ADMIN, UserRole.ORGANIZATION_ADMIN].includes(actor.role)
  ) {
    throw new HttpError(403, "You cannot filter projects by assigned user");
  }
  if (input.sort === "budget" && !canViewBudget(actor))
    throw new HttpError(403, "Budget information is restricted");
  const pattern = searchPattern(input.search);
  const filter = {
    ...projectScope(actor),
    ...(input.organizationId && { organizationId: input.organizationId }),
    ...(input.assignedUserId && { teamMembers: input.assignedUserId }),
    ...(input.status && { status: input.status }),
    ...(input.search && { $or: [{ name: pattern }, { location: pattern }] }),
  };
  const [projects, total] = await Promise.all([
    Project.find(filter)
      .sort({ [input.sort]: input.order, _id: 1 })
      .skip((input.page - 1) * input.limit)
      .limit(input.limit),
    Project.countDocuments(filter),
  ]);
  res.json({
    success: true,
    data: await projectSummaries(actor, projects),
    pagination: pageInfo(input.page, input.limit, total),
  });
};

export const createProject: RequestHandler = async (req, res) => {
  const actor = actorOf(req);
  noQuery.parse(req.query);
  const input = projectCreate.parse(req.body);
  const organizationId = tenantId(actor);
  validateDates(input.startDate, input.expectedCompletionDate);
  await validateTeam(organizationId, input.teamMembers);
  const { project, notified } = await mongoose.connection.transaction(
    async (session) => {
      const created = await new Project({
        ...input,
        organizationId,
        createdBy: actor._id,
      }).save({ session });
      await recordActivity(
        actor,
        "project.created",
        { ...workScope(created), _id: created._id },
        session,
      );
      const notified = await notifyProject(
        workScope(created),
        created.teamMembers,
        session,
      );
      return { project: created, notified };
    },
  );
  publishChange("project", { ...workScope(project), _id: project._id });
  publishChange("activity", { ...workScope(project), resourceType: "project" });
  publishNotifications(workScope(project), notified);
  const [data] = await projectSummaries(actor, [project]);
  res.status(201).json({ success: true, data });
};

export const getProject: RequestHandler = async (req, res) => {
  const { id } = idParams.parse(req.params);
  noQuery.parse(req.query);
  const actor = actorOf(req);
  const project = await requireProject(actor, id);
  const [data] = await projectSummaries(actor, [project]);
  res.json({ success: true, data });
};

export const updateProject: RequestHandler = async (req, res) => {
  const { id } = idParams.parse(req.params);
  noQuery.parse(req.query);
  const actor = actorOf(req);
  const input = projectUpdate.parse(req.body);
  if (
    input.budget !== undefined &&
    actor.role !== UserRole.ORGANIZATION_ADMIN
  ) {
    throw new HttpError(
      403,
      "Only an Organization Admin can change the budget",
    );
  }
  const { project, notified } = await withProjectWrite(
    actor,
    id,
    async (current, session) => {
      validateDates(
        input.startDate ?? current.startDate,
        input.expectedCompletionDate ?? current.expectedCompletionDate,
      );
      const statusChanged =
        input.status !== undefined && input.status !== current.status;
      current.set(input);
      await current.save({ session });
      await recordActivity(
        actor,
        statusChanged ? "project.status_changed" : "project.updated",
        { ...workScope(current), _id: current._id },
        session,
      );
      const notified = statusChanged
        ? await notifyProject(workScope(current), undefined, session)
        : [];
      return { project: current, notified };
    },
  );
  publishChange("project", { ...workScope(project), _id: project._id });
  publishChange("activity", { ...workScope(project), resourceType: "project" });
  publishNotifications(workScope(project), notified);
  const [data] = await projectSummaries(actor, [project]);
  res.json({ success: true, data });
};

export const updateTeam: RequestHandler = async (req, res) => {
  const { id } = idParams.parse(req.params);
  noQuery.parse(req.query);
  const actor = actorOf(req);
  const { teamMembers } = teamUpdate.parse(req.body);
  const { scope, added, removed, notified } = await withProjectWrite(
    actor,
    id,
    async (project, session) => {
      const current = project.teamMembers.map(String);
      await validateTeam(
        project.organizationId,
        teamMembers.filter((member) => !current.includes(member)),
        session,
      );
      const removedIds = current.filter(
        (member) => !teamMembers.includes(member),
      );
      await checkContractorTeamRemoval(workScope(project), removedIds, session);
      if (
        removedIds.length &&
        (await Task.exists({
          ...workScope(project),
          status: { $ne: "done" },
          assigneeIds: { $in: removedIds },
        }).session(session))
      ) {
        throw new HttpError(
          409,
          "Reassign active tasks before removing their team members",
        );
      }
      const removed = project.teamMembers.filter((member) =>
        removedIds.includes(String(member)),
      );
      project.set({ teamMembers });
      await project.save({ session });
      const added = project.teamMembers.filter(
        (member) => !current.includes(String(member)),
      );
      const scope = workScope(project);
      if (added.length || removed.length) {
        await recordActivity(
          actor,
          "project.team_changed",
          { ...scope, _id: project._id },
          session,
        );
      }
      const notified = added.length
        ? await notifyProject(scope, added, session)
        : [];
      return { scope, added, removed, notified };
    },
  );
  publishChange("project", { ...scope, _id: scope.projectId });
  publishChange("activity", { ...scope, resourceType: "project" });
  for (const userId of [...added, ...removed])
    publishChange("access", { ...scope, userId });
  publishNotifications(scope, notified);
  res.json({ success: true, data: { teamMembers } });
};

export const getTeam: RequestHandler = async (req, res) => {
  const { projectId } = projectParams.parse(req.params);
  noQuery.parse(req.query);
  const actor = actorOf(req);
  forbidContractor(actor);
  const project = await requireProject(actor, projectId);
  const users = await User.find({
    organizationId: project.organizationId,
    _id: { $in: project.teamMembers },
  })
    .select("name role isActive")
    .sort({ name: 1 });
  res.json({
    success: true,
    data: users.map((user) => ({
      id: user.id,
      name: user.name,
      role: user.role,
      isActive: user.isActive,
    })),
  });
};

export const teamOptions: RequestHandler = async (req, res) => {
  const { page, limit, search } = lookupQuery.parse(req.query);
  const organizationId = tenantId(actorOf(req));
  const pattern = searchPattern(search);
  const filter = {
    organizationId,
    isActive: true,
    role: { $in: teamRoles },
    ...(search && { $or: [{ name: pattern }, { email: pattern }] }),
  };
  const [users, total] = await Promise.all([
    User.find(filter)
      .select("name role")
      .sort({ name: 1, _id: 1 })
      .skip((page - 1) * limit)
      .limit(limit),
    User.countDocuments(filter),
  ]);
  res.json({
    success: true,
    data: users.map((user) => ({
      id: user.id,
      name: user.name,
      role: user.role,
    })),
    pagination: pageInfo(page, limit, total),
  });
};

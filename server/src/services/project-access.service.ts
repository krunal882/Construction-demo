import type { Request } from "express";
import mongoose, {
  type ClientSession,
  type HydratedDocument,
  type Types,
} from "mongoose";
import { HttpError } from "../middleware/error.middleware";
import { Project } from "../models/project.model";
import type { UserFields } from "../models/user.model";
import { UserRole } from "../types/auth";

export type ProjectActor = HydratedDocument<UserFields>;
export type ProjectDocument = InstanceType<typeof Project>;
export type WorkScope = {
  organizationId: Types.ObjectId;
  projectId: Types.ObjectId;
};

export const projectManagers = [
  UserRole.ORGANIZATION_ADMIN,
  UserRole.PROJECT_MANAGER,
];
export const taskCreators = [...projectManagers, UserRole.SITE_ENGINEER];
export const teamRoles = [
  UserRole.PROJECT_MANAGER,
  UserRole.SITE_ENGINEER,
  UserRole.CONTRACTOR,
];

export function actorOf(req: Request) {
  if (!req.currentUser) throw new HttpError(401, "Sign in to continue");
  return req.currentUser;
}

export function tenantId(actor: ProjectActor) {
  if (!actor.organizationId)
    throw new HttpError(403, "An organization account is required");
  return actor.organizationId;
}

export function projectScope(actor: ProjectActor) {
  switch (actor.role) {
    case UserRole.SUPER_ADMIN:
      return {};
    case UserRole.ORGANIZATION_ADMIN:
      return { organizationId: tenantId(actor) };
    default:
      return { organizationId: tenantId(actor), teamMembers: actor._id };
  }
}

export function workScope(project: ProjectDocument): WorkScope {
  return { organizationId: project.organizationId, projectId: project._id };
}

export async function requireProject(
  actor: ProjectActor,
  id: string | Types.ObjectId,
) {
  const project = await Project.findOne({ _id: id, ...projectScope(actor) });
  if (!project) throw new HttpError(404, "Project not found");
  return project;
}

export async function withProjectWrite<T>(
  actor: ProjectActor,
  id: string | Types.ObjectId,
  work: (project: ProjectDocument, session: ClientSession) => Promise<T>,
) {
  const organizationId = tenantId(actor);
  return mongoose.connection.transaction(async (session) => {
    // Write the project before related reads. Competing changes retry with a fresh snapshot.
    const project = await Project.findOneAndUpdate(
      { _id: id, ...projectScope(actor), organizationId },
      { $inc: { coordinationVersion: 1 } },
      { returnDocument: "after", session, timestamps: false },
    );
    if (!project) throw new HttpError(404, "Project not found");
    return work(project, session);
  });
}

export function canViewBudget(actor: ProjectActor) {
  return (
    actor.role === UserRole.SUPER_ADMIN || projectManagers.includes(actor.role)
  );
}

export function canManageTasks(actor: ProjectActor) {
  return projectManagers.includes(actor.role);
}

export function canChangeTaskStatus(
  actor: ProjectActor,
  assigneeIds: readonly Types.ObjectId[],
) {
  return (
    canManageTasks(actor) ||
    ((actor.role === UserRole.SITE_ENGINEER ||
      actor.role === UserRole.CONTRACTOR) &&
      assigneeIds.some((id) => id.equals(actor._id)))
  );
}

export function contractorTaskScope(actor: ProjectActor) {
  return actor.role === UserRole.CONTRACTOR ? { assigneeIds: actor._id } : {};
}

export function forbidContractor(actor: ProjectActor) {
  if (actor.role === UserRole.CONTRACTOR)
    throw new HttpError(403, "This project information is restricted");
}

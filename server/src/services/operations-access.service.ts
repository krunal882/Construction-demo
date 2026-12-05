import { HttpError } from "../middleware/error.middleware";
import { Contractor } from "../models/contractor.model";
import { Project } from "../models/project.model";
import { UserRole } from "../types/auth";
import {
  projectScope,
  requireProject,
  tenantId,
  workScope,
  type ProjectActor,
} from "./project-access.service";

export function organizationScope(
  actor: ProjectActor,
  organizationId?: string,
) {
  if (actor.role === UserRole.SUPER_ADMIN)
    return organizationId ? { organizationId } : {};
  if (organizationId)
    throw new HttpError(403, "Only the Super Admin can filter by organization");
  return { organizationId: tenantId(actor) };
}

export async function operationProjectScope(
  actor: ProjectActor,
  projectId?: string,
  organizationId?: string,
) {
  const tenant = organizationScope(actor, organizationId);
  if (projectId) {
    const project = await requireProject(actor, projectId);
    if (organizationId && !project.organizationId.equals(organizationId))
      throw new HttpError(404, "Project not found");
    return workScope(project);
  }
  if (
    actor.role === UserRole.SUPER_ADMIN ||
    actor.role === UserRole.ORGANIZATION_ADMIN
  )
    return tenant;
  const projects = await Project.find(projectScope(actor)).select("_id").lean();
  return { ...tenant, projectId: { $in: projects.map(({ _id }) => _id) } };
}

export async function ownContractor(actor: ProjectActor) {
  const profile = await Contractor.findOne({
    organizationId: tenantId(actor),
    userId: actor._id,
  });
  if (!profile) throw new HttpError(404, "Contractor profile not found");
  return profile;
}

export function hasContractFinancialAccess(actor: ProjectActor) {
  return actor.role !== UserRole.SITE_ENGINEER;
}

export function isDuplicateKey(error: unknown) {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === 11000
  );
}

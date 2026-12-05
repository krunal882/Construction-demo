import type { ClientSession, Types } from "mongoose";
import { ActivityLog } from "../models/activity-log.model";
import type { ProjectActor } from "./project-access.service";
import { publishChange } from "./realtime.service";

export type ActivityTarget = {
  _id: Types.ObjectId;
  organizationId?: Types.ObjectId | null;
  projectId?: Types.ObjectId | null;
};

export async function recordActivity(
  actor: ProjectActor,
  action: string,
  target: ActivityTarget,
  session?: ClientSession,
) {
  const [resourceType, operation] = action.split(".");
  const entry = new ActivityLog({
    organizationId: target.organizationId ?? actor.organizationId ?? null,
    projectId: target.projectId,
    actorId: actor._id,
    actorName: actor.name,
    actorRole: actor.role,
    action,
    resourceType,
    resourceId: target._id,
    description: [resourceType, operation]
      .map((part) => part?.replaceAll("_", " "))
      .join(" "),
  });
  if (session) {
    await entry.save({ session });
    return;
  }
  try {
    await entry.save();
  } catch {
    console.error("Could not record activity", action);
    return;
  }
  publishChange("activity", entry);
}

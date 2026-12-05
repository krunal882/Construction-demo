import { recordActivity } from "../services/activity.service";
import { publishChange } from "../services/realtime.service";
import type { RequestHandler } from "express";
import { Approval } from "../models/approval.model";
import { ContractorAssignment } from "../models/contractor-assignment.model";
import { submitMilestoneForApproval } from "../services/approval-record.service";
import { HttpError } from "../middleware/error.middleware";
import { Phase } from "../models/phase.model";
import { Milestone } from "../models/milestone.model";
import { Task } from "../models/task.model";
import {
  actorOf,
  forbidContractor,
  requireProject,
  tenantId,
  withProjectWrite,
  workScope,
} from "../services/project-access.service";
import {
  idParams,
  milestoneCreate,
  milestoneUpdate,
  noQuery,
  phaseCreate,
  phaseUpdate,
  projectParams,
  todayUtc,
} from "../utils/project-validation";
import { z } from "zod";

function validatePhaseDates(startDate: Date, endDate: Date) {
  if (endDate < startDate)
    throw new HttpError(
      400,
      "Phase end date must be on or after the start date",
    );
}

export const listPhases: RequestHandler = async (req, res) => {
  const { projectId } = projectParams.parse(req.params);
  noQuery.parse(req.query);
  const actor = actorOf(req);
  forbidContractor(actor);
  const project = await requireProject(actor, projectId);
  const data = await Phase.find(workScope(project)).sort({ order: 1, _id: 1 });
  res.json({ success: true, data });
};

export const createPhase: RequestHandler = async (req, res) => {
  const { projectId } = projectParams.parse(req.params);
  noQuery.parse(req.query);
  const input = phaseCreate.parse(req.body);
  validatePhaseDates(input.startDate, input.endDate);
  const data = await withProjectWrite(
    actorOf(req),
    projectId,
    async (project, session) => {
      const phase = await new Phase({ ...input, ...workScope(project) }).save({
        session,
      });
      await recordActivity(actorOf(req), "phase.created", phase, session);
      return phase;
    },
  );
  publishChange("project", {
    organizationId: data.organizationId,
    projectId: data.projectId,
    _id: data.projectId,
  });
  publishChange("activity", {
    organizationId: data.organizationId,
    projectId: data.projectId,
    resourceType: data instanceof Phase ? "phase" : "milestone",
  });
  res.status(201).json({ success: true, data });
};

export const updatePhase: RequestHandler = async (req, res) => {
  const { id } = idParams.parse(req.params);
  noQuery.parse(req.query);
  const input = phaseUpdate.parse(req.body);
  const actor = actorOf(req);
  const current = await Phase.findOne({
    _id: id,
    organizationId: tenantId(actor),
  }).select("projectId");
  if (!current) throw new HttpError(404, "Phase not found");
  const data = await withProjectWrite(
    actor,
    current.projectId,
    async (project, session) => {
      const phase = await Phase.findOne({
        _id: id,
        ...workScope(project),
      }).session(session);
      if (!phase) throw new HttpError(404, "Phase not found");
      validatePhaseDates(
        input.startDate ?? phase.startDate,
        input.endDate ?? phase.endDate,
      );
      phase.set(input);
      return phase.save({ session });
    },
  );
  res.json({ success: true, data });
};

export const deletePhase: RequestHandler = async (req, res) => {
  const { id } = idParams.parse(req.params);
  noQuery.parse(req.query);
  const actor = actorOf(req);
  const current = await Phase.findOne({
    _id: id,
    organizationId: tenantId(actor),
  }).select("projectId");
  if (!current) throw new HttpError(404, "Phase not found");
  await withProjectWrite(actor, current.projectId, async (project, session) => {
    const scope = workScope(project);
    if (
      (await Milestone.exists({ ...scope, phaseId: id }).session(session)) ||
      (await Task.exists({ ...scope, phaseId: id }).session(session)) ||
      (await ContractorAssignment.exists({ ...scope, phaseId: id }).session(
        session,
      ))
    ) {
      throw new HttpError(
        409,
        "Reassign related tasks, milestones and contractor work before deleting this phase",
      );
    }
    const result = await Phase.deleteOne({ _id: id, ...scope }).session(
      session,
    );
    if (!result.deletedCount) throw new HttpError(404, "Phase not found");
  });
  res.json({ success: true, data: null });
};

export const listMilestones: RequestHandler = async (req, res) => {
  const { projectId } = projectParams.parse(req.params);
  noQuery.parse(req.query);
  const actor = actorOf(req);
  forbidContractor(actor);
  const project = await requireProject(actor, projectId);
  const milestones = await Milestone.find(workScope(project))
    .sort({ dueDate: 1, _id: 1 })
    .lean();
  const today = todayUtc();
  const approvals = await Approval.find({
    ...workScope(project),
    type: "milestone",
    resourceId: { $in: milestones.map(({ _id }) => _id) },
  })
    .select("resourceId status reviewerComment reviewedAt")
    .sort({ requestedAt: 1, _id: 1 })
    .lean();
  const latest = new Map(
    approvals.map((approval) => [String(approval.resourceId), approval]),
  );
  const data = milestones.map((milestone) => {
    const approval = latest.get(String(milestone._id));
    return {
      ...milestone,
      delayed: milestone.status !== "completed" && milestone.dueDate < today,
      approvalId: approval?._id,
      approvalStatus: approval?.status,
      reviewerComment: approval?.reviewerComment,
      reviewedAt: approval?.reviewedAt,
    };
  });
  res.json({ success: true, data });
};

export const createMilestone: RequestHandler = async (req, res) => {
  const { projectId } = projectParams.parse(req.params);
  noQuery.parse(req.query);
  const input = milestoneCreate.parse(req.body);
  const data = await withProjectWrite(
    actorOf(req),
    projectId,
    async (project, session) => {
      const scope = workScope(project);
      if (
        !(await Phase.exists({ ...scope, _id: input.phaseId }).session(session))
      )
        throw new HttpError(400, "Choose a phase from this project");
      const milestone = await new Milestone({ ...input, ...scope }).save({
        session,
      });
      await recordActivity(
        actorOf(req),
        "milestone.created",
        milestone,
        session,
      );
      return milestone;
    },
  );
  publishChange("project", {
    organizationId: data.organizationId,
    projectId: data.projectId,
    _id: data.projectId,
  });
  publishChange("activity", {
    organizationId: data.organizationId,
    projectId: data.projectId,
    resourceType: data instanceof Phase ? "phase" : "milestone",
  });
  res.status(201).json({ success: true, data });
};

export const updateMilestone: RequestHandler = async (req, res) => {
  const { id } = idParams.parse(req.params);
  noQuery.parse(req.query);
  const actor = actorOf(req);
  const input = milestoneUpdate.parse(req.body);
  const current = await Milestone.findOne({
    _id: id,
    organizationId: tenantId(actor),
  }).select("projectId");
  if (!current) throw new HttpError(404, "Milestone not found");
  const data = await withProjectWrite(
    actor,
    current.projectId,
    async (project, session) => {
      const scope = workScope(project);
      const milestone = await Milestone.findOne({ ...scope, _id: id }).session(
        session,
      );
      if (!milestone) throw new HttpError(404, "Milestone not found");
      if (
        milestone.status === "completed" ||
        milestone.status === "pending_approval"
      )
        throw new HttpError(
          409,
          "This milestone cannot be edited while completed or awaiting approval",
        );
      if (input.phaseId && !milestone.phaseId.equals(input.phaseId)) {
        if (
          !(await Phase.exists({ ...scope, _id: input.phaseId }).session(
            session,
          ))
        )
          throw new HttpError(400, "Choose a phase from this project");
        if (await Task.exists({ ...scope, milestoneId: id }).session(session))
          throw new HttpError(
            409,
            "Remove linked tasks before changing the milestone phase",
          );
      }
      milestone.set(input);
      return milestone.save({ session });
    },
  );
  publishChange("project", {
    organizationId: data.organizationId,
    projectId: data.projectId,
    _id: data.projectId,
  });
  res.json({ success: true, data });
};

export const submitMilestone: RequestHandler = async (req, res) => {
  const { id } = idParams.parse(req.params);
  noQuery.parse(req.query);
  z.strictObject({}).parse(req.body ?? {});
  const data = await submitMilestoneForApproval(actorOf(req), id);
  res.json({ success: true, data });
};

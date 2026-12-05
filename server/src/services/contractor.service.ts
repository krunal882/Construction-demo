import { recordActivity } from "./activity.service";
import {
  notifyApproval,
  notifyProject,
  publishNotifications,
} from "./notification.service";
import { publishChange } from "./realtime.service";
import mongoose, { type ClientSession, type Types } from "mongoose";
import type { z } from "zod";
import { HttpError } from "../middleware/error.middleware";
import { Contractor } from "../models/contractor.model";
import { ContractorAssignment } from "../models/contractor-assignment.model";
import { ContractorInvoice } from "../models/contractor-invoice.model";
import { ContractorProgress } from "../models/contractor-progress.model";
import { Phase } from "../models/phase.model";
import { User } from "../models/user.model";
import { UserRole } from "../types/auth";
import {
  assignmentCreate,
  assignmentUpdate,
  contractorCreate,
  invoiceCreate,
  progressCreate,
} from "../utils/operations-validation";
import { createApproval } from "./approval-record.service";
import { ownContractor } from "./operations-access.service";
import {
  tenantId,
  withProjectWrite,
  workScope,
  type ProjectActor,
  type WorkScope,
} from "./project-access.service";

type AssignmentDoc = InstanceType<typeof ContractorAssignment>;
type ContractorDoc = InstanceType<typeof Contractor>;

async function activeContractor(
  organizationId: Types.ObjectId,
  id: string | Types.ObjectId,
  session: ClientSession,
) {
  const contractor = await Contractor.findOneAndUpdate(
    { organizationId, _id: id, isActive: true },
    { $inc: { revision: 1 } },
    { returnDocument: "after", session, timestamps: false },
  );
  if (!contractor) {
    if (
      !(await Contractor.exists({ organizationId, _id: id }).session(session))
    )
      throw new HttpError(404, "Contractor not found");
    throw new HttpError(409, "This contractor profile is inactive");
  }
  const user = await User.findOneAndUpdate(
    {
      organizationId,
      _id: contractor.userId,
      role: UserRole.CONTRACTOR,
      isActive: true,
    },
    { $inc: { __v: 1 } },
    { returnDocument: "after", session, timestamps: false },
  ).select("_id");
  if (!user)
    throw new HttpError(409, "The contractor account is inactive or invalid");
  return contractor;
}

export function createContractor(
  actor: ProjectActor,
  input: z.infer<typeof contractorCreate>,
) {
  return mongoose.connection.transaction(async (session) => {
    const organizationId = tenantId(actor);
    // Profile creation and a concurrent role change must write the same user.
    const account = await User.findOneAndUpdate(
      {
        _id: input.userId,
        organizationId,
        role: UserRole.CONTRACTOR,
        isActive: true,
      },
      { $inc: { __v: 1 } },
      { returnDocument: "after", session, timestamps: false },
    );
    if (!account)
      throw new HttpError(
        400,
        "Choose an active contractor account in this organization",
      );
    if (
      await Contractor.exists({ organizationId, userId: account._id }).session(
        session,
      )
    ) {
      throw new HttpError(409, "This contractor account already has a profile");
    }
    return new Contractor({
      ...input,
      organizationId,
      createdBy: actor._id,
    }).save({ session });
  });
}

function validateDates(startDate: Date, expectedCompletionDate: Date) {
  if (expectedCompletionDate < startDate)
    throw new HttpError(
      400,
      "Expected completion must be on or after the start date",
    );
}

async function validatePhase(
  scope: WorkScope,
  phaseId: string | null | undefined,
  session: ClientSession,
) {
  if (
    phaseId &&
    !(await Phase.exists({ ...scope, _id: phaseId }).session(session))
  ) {
    throw new HttpError(400, "Choose a phase from this project");
  }
}

export async function createContractorAssignment(
  actor: ProjectActor,
  input: z.infer<typeof assignmentCreate>,
  seedId?: Types.ObjectId,
) {
  validateDates(input.startDate, input.expectedCompletionDate);
  const { assignment, addedUser, notified } = await withProjectWrite(
    actor,
    input.projectId,
    async (project, session) => {
      const scope = workScope(project);
      const contractor = await activeContractor(
        scope.organizationId,
        input.contractorId,
        session,
      );
      const addedUser = !project.teamMembers.some((id) =>
        id.equals(contractor.userId),
      )
        ? contractor.userId
        : undefined;
      if (addedUser) {
        if (actor.role !== UserRole.ORGANIZATION_ADMIN)
          throw new HttpError(
            409,
            "An Organization Admin must add this contractor to the project team first",
          );
        if (project.teamMembers.length >= 100)
          throw new HttpError(
            409,
            "The project team has reached its maximum size",
          );
        project.teamMembers.push(contractor.userId);
        await project.save({ session });
        if (!seedId) {
          await recordActivity(
            actor,
            "project.team_changed",
            { ...scope, _id: project._id },
            session,
          );
        }
      }
      await validatePhase(scope, input.phaseId, session);
      const assignment = await new ContractorAssignment({
        ...input,
        ...(seedId && { _id: seedId }),
        ...scope,
        createdBy: actor._id,
      }).save({ session });
      if (!seedId)
        await recordActivity(
          actor,
          "contractor_assignment.created",
          assignment,
          session,
        );
      const notified =
        addedUser && !seedId
          ? await notifyProject(scope, [addedUser], session)
          : [];
      return { assignment, addedUser, notified };
    },
  );
  if (addedUser && !seedId) {
    publishChange("access", {
      userId: addedUser,
      organizationId: assignment.organizationId,
    });
    publishNotifications(assignment, notified);
  }
  return assignment;
}

export async function invoiceCommitments(
  assignment: AssignmentDoc,
  session: ClientSession,
) {
  const [totals] = await ContractorInvoice.aggregate<{ total: number }>([
    {
      $match: {
        organizationId: assignment.organizationId,
        projectId: assignment.projectId,
        assignmentId: assignment._id,
        contractorId: assignment.contractorId,
        status: { $in: ["pending_approval", "approved"] },
      },
    },
    { $group: { _id: null, total: { $sum: "$amountPaise" } } },
  ]).session(session);
  return totals?.total ?? 0;
}

async function lockAssignment(
  scope: WorkScope,
  id: string | Types.ObjectId,
  session: ClientSession,
  contractor?: ContractorDoc,
) {
  const assignment = await ContractorAssignment.findOneAndUpdate(
    { ...scope, _id: id, ...(contractor && { contractorId: contractor._id }) },
    { $inc: { revision: 1 } },
    { returnDocument: "after", session, timestamps: false },
  );
  if (!assignment) throw new HttpError(404, "Contractor assignment not found");
  return assignment;
}

export async function updateContractorAssignment(
  actor: ProjectActor,
  id: string,
  input: z.infer<typeof assignmentUpdate>,
) {
  const initial = await ContractorAssignment.findOne({
    _id: id,
    organizationId: tenantId(actor),
  }).select("projectId");
  if (!initial) throw new HttpError(404, "Contractor assignment not found");
  return withProjectWrite(
    actor,
    initial.projectId,
    async (project, session) => {
      const scope = workScope(project);
      const assignment = await lockAssignment(scope, id, session);
      validateDates(
        input.startDate ?? assignment.startDate,
        input.expectedCompletionDate ?? assignment.expectedCompletionDate,
      );
      await validatePhase(scope, input.phaseId, session);
      if (
        input.agreedAmountPaise !== undefined &&
        input.agreedAmountPaise <
          (await invoiceCommitments(assignment, session))
      ) {
        throw new HttpError(
          409,
          "Agreed cost cannot be lower than pending and approved invoice commitments",
        );
      }
      if (
        input.status &&
        input.status !== assignment.status &&
        ["assigned", "in_progress"].includes(input.status)
      ) {
        const contractor = await activeContractor(
          scope.organizationId,
          assignment.contractorId,
          session,
        );
        if (!project.teamMembers.some((id) => id.equals(contractor.userId)))
          throw new HttpError(
            409,
            "Add the contractor back to the project team before reopening their work",
          );
      }
      assignment.set(input);
      await assignment.save({ session });
      await recordActivity(
        actor,
        "contractor_assignment.updated",
        assignment,
        session,
      );
      return assignment;
    },
  );
}

async function withOwnAssignment<T>(
  actor: ProjectActor,
  id: string,
  work: (assignment: AssignmentDoc, session: ClientSession) => Promise<T>,
) {
  const contractor = await ownContractor(actor);
  const initial = await ContractorAssignment.findOne({
    _id: id,
    organizationId: contractor.organizationId,
    contractorId: contractor._id,
  }).select("projectId");
  if (!initial) throw new HttpError(404, "Contractor assignment not found");
  return withProjectWrite(
    actor,
    initial.projectId,
    async (project, session) => {
      const current = await activeContractor(
        contractor.organizationId,
        contractor._id,
        session,
      );
      const assignment = await lockAssignment(
        workScope(project),
        id,
        session,
        current,
      );
      return work(assignment, session);
    },
  );
}

export function submitProgress(
  actor: ProjectActor,
  id: string,
  input: z.infer<typeof progressCreate>,
) {
  return withOwnAssignment(actor, id, async (assignment, session) => {
    if (assignment.status === "cancelled")
      throw new HttpError(409, "This assignment is cancelled");
    if (input.progress < assignment.progress)
      throw new HttpError(
        409,
        "Progress cannot be lower than the previous submission",
      );
    const record = await new ContractorProgress({
      organizationId: assignment.organizationId,
      projectId: assignment.projectId,
      contractorId: assignment.contractorId,
      assignmentId: assignment._id,
      submittedBy: actor._id,
      ...input,
    }).save({ session });
    assignment.progress = input.progress;
    if (assignment.status === "assigned") assignment.status = "in_progress";
    await assignment.save({ session });
    await recordActivity(
      actor,
      "contractor_progress.submitted",
      record,
      session,
    );
    return record;
  });
}

export async function submitContractorInvoice(
  actor: ProjectActor,
  input: z.infer<typeof invoiceCreate>,
) {
  const { invoice, approval, notified } = await withOwnAssignment(
    actor,
    input.assignmentId,
    async (assignment, session) => {
      if (!["in_progress", "completed"].includes(assignment.status))
        throw new HttpError(
          409,
          "Invoices require work in progress or completed work",
        );
      const scope = {
        organizationId: assignment.organizationId,
        projectId: assignment.projectId,
      };
      if (
        await ContractorInvoice.exists({
          organizationId: assignment.organizationId,
          contractorId: assignment.contractorId,
          invoiceNumber: input.invoiceNumber,
        }).session(session)
      )
        throw new HttpError(
          409,
          "This contractor already used that invoice number",
        );
      // Locking the assignment before summing invoices prevents write skew across submissions.
      const committed = await invoiceCommitments(assignment, session);
      if (input.amountPaise > assignment.agreedAmountPaise - committed)
        throw new HttpError(
          409,
          "This invoice exceeds the remaining agreed amount",
        );
      const invoice = await new ContractorInvoice({
        ...input,
        ...scope,
        assignmentId: assignment._id,
        contractorId: assignment.contractorId,
        submittedBy: actor._id,
      }).save({ session });
      const approval = await createApproval(
        scope,
        "contractor_invoice",
        invoice._id,
        actor._id,
        session,
        invoice.submittedAt,
      );
      await recordActivity(
        actor,
        "contractor_invoice.submitted",
        invoice,
        session,
      );
      const notified = await notifyApproval(approval, undefined, session);
      return { invoice, approval, notified };
    },
  );
  publishChange("approval", approval);
  publishChange("activity", {
    organizationId: invoice.organizationId,
    projectId: invoice.projectId,
    resourceType: "contractor_invoice",
  });
  publishNotifications(approval, notified);
  return invoice;
}

export async function applyInvoiceDecision(
  scope: WorkScope,
  id: Types.ObjectId,
  decision: "approved" | "rejected",
  time: Date,
  session: ClientSession,
) {
  const invoice = await ContractorInvoice.findOne({
    ...scope,
    _id: id,
    status: "pending_approval",
  }).session(session);
  if (!invoice)
    throw new HttpError(409, "The invoice is no longer pending approval");
  const assignment = await lockAssignment(scope, invoice.assignmentId, session);
  if (!assignment.contractorId.equals(invoice.contractorId))
    throw new HttpError(409, "The invoice assignment is invalid");
  if (
    decision === "approved" &&
    (await invoiceCommitments(assignment, session)) >
      assignment.agreedAmountPaise
  ) {
    throw new HttpError(
      409,
      "Invoice commitments exceed the agreed assignment amount",
    );
  }
  invoice.status = decision;
  if (decision === "approved") invoice.approvedAt = time;
  else invoice.rejectedAt = time;
  await invoice.save({ session });
}

export async function checkContractorTeamRemoval(
  scope: WorkScope,
  userIds: string[],
  session: ClientSession,
) {
  if (!userIds.length) return;
  const contractors = await Contractor.find({
    organizationId: scope.organizationId,
    userId: { $in: userIds },
  })
    .select("_id")
    .session(session)
    .lean();
  if (!contractors.length) return;
  const filter = {
    ...scope,
    contractorId: { $in: contractors.map(({ _id }) => _id) },
  };
  if (
    (await ContractorAssignment.exists({
      ...filter,
      status: { $in: ["assigned", "in_progress"] },
    }).session(session)) ||
    (await ContractorInvoice.exists({
      ...filter,
      $or: [
        { status: "pending_approval" },
        { status: "approved", paidAt: null },
      ],
    }).session(session))
  ) {
    throw new HttpError(
      409,
      "Resolve active contractor work and unresolved invoices before removing this team member",
    );
  }
}

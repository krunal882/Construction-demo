import type { ClientSession, Types } from "mongoose";
import { Notification } from "../models/notification.model";
import { Organization } from "../models/organization.model";
import { Project } from "../models/project.model";
import { Task } from "../models/task.model";
import { User } from "../models/user.model";
import { UserRole } from "../types/auth";
import { isDuplicateKey } from "./operations-access.service";
import type { WorkScope } from "./project-access.service";
import { publishChange } from "./realtime.service";

type Notice = WorkScope & {
  userId: Types.ObjectId;
  type: string;
  title: string;
  message: string;
  resourceType: string;
  resourceId: Types.ObjectId;
  deduplicationKey?: string;
};

async function notify(notice: Notice, session?: ClientSession) {
  const row = new Notification(notice);
  if (session) {
    await row.save({ session });
    return;
  }
  try {
    await row.save();
    publishChange("notification:created", row);
  } catch (error) {
    if (!isDuplicateKey(error)) throw error;
  }
}

export function publishNotifications(
  scope: WorkScope,
  users: Types.ObjectId[],
) {
  for (const userId of users)
    publishChange("notification:created", {
      userId,
      organizationId: scope.organizationId,
      projectId: scope.projectId,
    });
}

async function eligibleUsers(scope: WorkScope, session?: ClientSession) {
  const organization = await Organization.exists({
    _id: scope.organizationId,
    isActive: true,
  }).session(session ?? null);
  if (!organization) return [];
  const project = await Project.findOne({
    _id: scope.projectId,
    organizationId: scope.organizationId,
  })
    .select("teamMembers")
    .session(session ?? null);
  if (!project) return [];
  return User.find({
    organizationId: scope.organizationId,
    isActive: true,
    $or: [
      { role: UserRole.ORGANIZATION_ADMIN },
      { _id: { $in: project.teamMembers } },
    ],
  })
    .select("role")
    .session(session ?? null);
}

type TaskAssignment = WorkScope & {
  _id: Types.ObjectId;
  assigneeIds: Types.ObjectId[];
  version: number;
};
export async function notifyAssignees(
  task: TaskAssignment,
  previous: Types.ObjectId[],
  session: ClientSession,
) {
  const newIds = task.assigneeIds.filter(
    (id) => !previous.some((old) => old.equals(id)),
  );
  if (!newIds.length) return [];
  const recipients: Types.ObjectId[] = [];
  for (const user of await eligibleUsers(task, session)) {
    if (newIds.some((id) => id.equals(user._id))) {
      await notify(
        {
          organizationId: task.organizationId,
          projectId: task.projectId,
          userId: user._id,
          type: "task_assignment",
          title: "Task assigned",
          message: "A project task was assigned to you.",
          resourceType: "task",
          resourceId: task._id,
        },
        session,
      );
      recipients.push(user._id);
    }
  }
  return recipients;
}

type ApprovalNotice = WorkScope & {
  _id: Types.ObjectId;
  requestedBy: Types.ObjectId;
  type: string;
};
export async function notifyApproval(
  approval: ApprovalNotice,
  decision: string | undefined,
  session: ClientSession,
) {
  const recipients: Types.ObjectId[] = [];
  for (const user of await eligibleUsers(approval, session)) {
    if (
      decision
        ? !user._id.equals(approval.requestedBy)
        : user._id.equals(approval.requestedBy) ||
          ![UserRole.ORGANIZATION_ADMIN, UserRole.PROJECT_MANAGER].includes(
            user.role,
          )
    )
      continue;
    await notify(
      {
        organizationId: approval.organizationId,
        projectId: approval.projectId,
        userId: user._id,
        type: decision ? "approval_decision" : "approval_review",
        title: decision ? "Approval decision" : "Approval requested",
        message: decision
          ? "Your request was " + decision + "."
          : "A project request is ready for review.",
        resourceType: "approval",
        resourceId: approval._id,
      },
      session,
    );
    recipients.push(user._id);
  }
  return recipients;
}

export async function notifyProject(
  scope: WorkScope,
  recipients: Types.ObjectId[] | undefined,
  session: ClientSession,
) {
  const notified: Types.ObjectId[] = [];
  for (const user of await eligibleUsers(scope, session)) {
    if (recipients && !recipients.some((id) => id.equals(user._id))) continue;
    await notify(
      {
        ...scope,
        userId: user._id,
        type: "project_update",
        title: recipients ? "Project assignment" : "Project status changed",
        message: recipients
          ? "You were added to a project."
          : "A project you can access has changed status.",
        resourceType: "project",
        resourceId: scope.projectId,
      },
      session,
    );
    notified.push(user._id);
  }
  return notified;
}

export async function checkDeadlines(now = new Date()) {
  const horizon = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  const cursor = Task.find({
    status: { $ne: "done" },
    dueDate: { $lte: horizon },
    "assigneeIds.0": { $exists: true },
  })
    .select("organizationId projectId assigneeIds dueDate")
    .lean()
    .cursor({ batchSize: 50 });
  for await (const task of cursor) {
    const overdue = task.dueDate <= now;
    const type = overdue ? "task_overdue" : "task_due_soon";
    const current = await Task.findOne({
      _id: task._id,
      organizationId: task.organizationId,
      dueDate: task.dueDate,
      status: { $ne: "done" },
    })
      .select("assigneeIds")
      .lean();
    if (!current) continue;
    for (const user of await eligibleUsers(task)) {
      if (!current.assigneeIds.some((id) => id.equals(user._id))) continue;
      await notify({
        organizationId: task.organizationId,
        projectId: task.projectId,
        userId: user._id,
        type,
        title: overdue ? "Task overdue" : "Task due soon",
        message: overdue
          ? "An assigned task is overdue."
          : "An assigned task is due within 24 hours.",
        resourceType: "task",
        resourceId: task._id,
        deduplicationKey: [type, task._id, task.dueDate.toISOString()].join(
          ":",
        ),
      });
    }
  }
}

export function startDeadlineReminders() {
  let running: Promise<void> | undefined;
  const check = () => {
    if (running) return;
    running = checkDeadlines()
      .catch(() => console.error("Deadline reminder check failed"))
      .finally(() => {
        running = undefined;
      });
  };
  check();
  const timer = setInterval(check, 15 * 60 * 1000);
  timer.unref();
  return async () => {
    clearInterval(timer);
    await running;
  };
}

export async function notifyContractorPayment(
  scope: WorkScope,
  userId: Types.ObjectId,
  invoiceId: Types.ObjectId,
  session: ClientSession,
) {
  const recipient = (await eligibleUsers(scope, session)).find(
    (user) => user._id.equals(userId) && user.role === UserRole.CONTRACTOR,
  );
  if (!recipient) return [];
  await notify(
    {
      ...scope,
      userId,
      type: "contractor_payment",
      title: "Invoice payment recorded",
      message: "A payment was recorded against your approved invoice.",
      resourceType: "invoice",
      resourceId: invoiceId,
    },
    session,
  );
  return [userId];
}

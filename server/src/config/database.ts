import { Expense } from "../models/expense.model";
import { ContractorPayment } from "../models/contractor-payment.model";
import { ActivityLog } from "../models/activity-log.model";
import { Document } from "../models/document.model";
import { Notification } from "../models/notification.model";
import mongoose from "mongoose";
import { Organization } from "../models/organization.model";
import { User } from "../models/user.model";
import { Project } from "../models/project.model";
import { Phase } from "../models/phase.model";
import { Milestone } from "../models/milestone.model";
import { Task } from "../models/task.model";
import { TaskComment } from "../models/task-comment.model";
import { Approval } from "../models/approval.model";
import { Contractor } from "../models/contractor.model";
import { ContractorAssignment } from "../models/contractor-assignment.model";
import { ContractorInvoice } from "../models/contractor-invoice.model";
import { ContractorProgress } from "../models/contractor-progress.model";
import { InventoryMovement } from "../models/inventory-movement.model";
import { Material } from "../models/material.model";
import { MaterialRequest } from "../models/material-request.model";
import { reconcileMilestoneApprovals } from "../services/approval-record.service";

export async function connectDatabase(uri: string) {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 });
  await Promise.all([
    Organization.init(),
    User.init(),
    Project.init(),
    Phase.init(),
    Milestone.init(),
    Task.init(),
    TaskComment.init(),
    Approval.init(),
    Expense.init(),
    ContractorPayment.init(),
    ActivityLog.init(),
    Document.init(),
    Notification.init(),
    Contractor.init(),
    ContractorAssignment.init(),
    ContractorInvoice.init(),
    ContractorProgress.init(),
    InventoryMovement.init(),
    Material.init(),
    MaterialRequest.init(),
  ]);
  await reconcileMilestoneApprovals();
}

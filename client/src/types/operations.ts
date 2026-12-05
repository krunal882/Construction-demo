export type PickerRecord = {
  invoiceNumber?: string;
  id: string;
  name?: string;
  companyName?: string;
  title?: string;
  sku?: string;
  availableQuantity?: number;
  unit?: string;
  email?: string;
};
export type Contractor = {
  id: string;
  userId: string;
  organizationId: string;
  companyName: string;
  specialization: string;
  isActive: boolean;
  contactPerson?: string;
  email?: string;
  phone?: string;
  address?: string;
  description: string;
  projects: { id: string; name: string }[];
};
export type Assignment = {
  id: string;
  contractorId: string;
  companyName?: string;
  contractorActive?: boolean;
  projectId: string;
  projectName?: string;
  phaseId: string | null;
  title: string;
  description: string;
  agreedAmountPaise?: number;
  startDate: string;
  expectedCompletionDate: string;
  progress: number;
  status: "assigned" | "in_progress" | "completed" | "cancelled";
};
export type Progress = {
  id: string;
  progress: number;
  description: string;
  submittedAt: string;
  submittedBy: string;
};
export type Invoice = {
  id: string;
  contractorId: string;
  companyName?: string;
  projectId: string;
  projectName?: string;
  assignmentId: string;
  assignmentTitle?: string;
  invoiceNumber: string;
  approvedAmountPaise: number;
  paidAmountPaise: number;
  outstandingAmountPaise: number;
  paymentStatus: "unpaid" | "partially_paid" | "paid";
  description: string;
  amountPaise: number;
  status: "pending_approval" | "approved" | "rejected";
  submittedAt: string;
  reviewedAt?: string | null;
  reviewerComment?: string;
};
export type Material = {
  id: string;
  name: string;
  sku: string;
  category: string;
  unit: string;
  stockQuantity: number;
  reservedQuantity: number;
  availableQuantity: number;
  reorderLevel: number;
  unitCostPaise?: number;
  description: string;
  isActive: boolean;
  lowStock: boolean;
};
export type MaterialRequest = {
  id: string;
  projectId: string;
  projectName?: string;
  materialId: string;
  materialName?: string;
  unit?: string;
  requestedBy: string;
  requesterName?: string;
  quantity: number;
  consumedQuantity: number;
  releasedQuantity: number;
  remainingQuantity: number;
  purpose: string;
  requiredDate: string;
  createdAt: string;
  status: string;
  canCancel: boolean;
  canConsume: boolean;
};
export type Movement = {
  id: string;
  materialId: string;
  materialName?: string;
  projectName?: string;
  actorName?: string;
  type: string;
  quantity: number;
  stockDelta: number;
  reservedDelta: number;
  stockAfter: number;
  reservedAfter: number;
  unitCostPaise?: number;
  reason: string;
  createdAt: string;
};
export type Approval = {
  id: string;
  type: "material_request" | "contractor_invoice" | "milestone";
  resourceId: string;
  resourceTitle?: string;
  projectId: string;
  projectName?: string;
  requestedBy: string;
  requesterName?: string;
  requestedAt: string;
  status: "pending" | "approved" | "rejected" | "cancelled";
  reviewedAt?: string;
  reviewerName?: string;
  reviewerComment?: string;
  canDecide: boolean;
  history: {
    action: string;
    actorId: string;
    actorName?: string;
    previousStatus?: string;
    newStatus: string;
    comment: string;
    timestamp: string;
  }[];
  resource?: Record<string, string | number | null>;
};
export const approvalTypes = [
  "material_request",
  "contractor_invoice",
  "milestone",
] as const;
export const approvalStatuses = [
  "pending",
  "approved",
  "rejected",
  "cancelled",
] as const;
export const invoiceStatuses = [
  "pending_approval",
  "approved",
  "rejected",
] as const;
export const assignmentStatuses = [
  "assigned",
  "in_progress",
  "completed",
  "cancelled",
] as const;
export const requestStatuses = [
  "pending_approval",
  "approved",
  "rejected",
  "cancelled",
  "partially_consumed",
  "consumed",
  "released",
] as const;
export const movementTypes = [
  "stock_in",
  "stock_out",
  "reservation",
  "reservation_release",
  "consumption",
  "adjustment",
] as const;

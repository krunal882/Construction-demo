import type { z } from "zod";
import { HttpError } from "../middleware/error.middleware";
import { Contractor } from "../models/contractor.model";
import { ContractorAssignment } from "../models/contractor-assignment.model";
import { ContractorInvoice } from "../models/contractor-invoice.model";
import { ContractorPayment } from "../models/contractor-payment.model";
import { Expense } from "../models/expense.model";
import type { paymentInput } from "../utils/finance-validation";
import { recordActivity } from "./activity.service";
import {
  notifyContractorPayment,
  publishNotifications,
} from "./notification.service";
import {
  isDuplicateKey,
  operationProjectScope,
} from "./operations-access.service";
import {
  requireProject,
  tenantId,
  withProjectWrite,
  workScope,
  type ProjectActor,
} from "./project-access.service";
import { publishChange } from "./realtime.service";
import { UserRole } from "../types/auth";

type PaymentInput = z.infer<typeof paymentInput>;
type Payment = InstanceType<typeof ContractorPayment>;

export function invoicePayment(invoice: {
  amountPaise: number;
  paidAmountPaise?: number | null;
  status: string;
}) {
  const approvedAmountPaise =
    invoice.status === "approved" ? invoice.amountPaise : 0;
  const paidAmountPaise = invoice.paidAmountPaise ?? 0;
  const outstandingAmountPaise = approvedAmountPaise - paidAmountPaise;
  return {
    approvedAmountPaise,
    paidAmountPaise,
    outstandingAmountPaise,
    paymentStatus: !paidAmountPaise
      ? ("unpaid" as const)
      : outstandingAmountPaise
        ? ("partially_paid" as const)
        : ("paid" as const),
  };
}

export async function paymentScope(
  actor: ProjectActor,
  projectId?: string,
  organizationId?: string,
) {
  if (actor.role !== UserRole.CONTRACTOR || projectId || organizationId) {
    const scope = await operationProjectScope(actor, projectId, organizationId);
    if (actor.role !== UserRole.CONTRACTOR) return scope;
  }
  const organization = tenantId(actor);
  const contractor = await Contractor.findOne({
    organizationId: organization,
    userId: actor._id,
  }).select("_id");
  return {
    organizationId: organization,
    contractorId: contractor?._id ?? null,
    ...(projectId ? { projectId } : {}),
  };
}

function replay(payment: Payment, invoiceId: string, input: PaymentInput) {
  if (
    !payment.invoiceId.equals(invoiceId) ||
    payment.amountPaise !== input.amountPaise ||
    +payment.paymentDate !== +input.paymentDate ||
    payment.paymentMethod !== input.paymentMethod ||
    payment.referenceNumber !== input.referenceNumber ||
    payment.notes !== input.notes
  ) {
    throw new HttpError(
      409,
      "This payment key was already used with different details",
    );
  }
  return { payment, created: false };
}

export async function recordPayment(
  actor: ProjectActor,
  invoiceId: string,
  input: PaymentInput,
) {
  const key = {
    organizationId: tenantId(actor),
    recordedBy: actor._id,
    idempotencyKey: input.idempotencyKey,
  };
  const initial = await ContractorInvoice.findOne({
    _id: invoiceId,
    organizationId: key.organizationId,
  }).select("projectId");
  if (!initial) throw new HttpError(404, "Invoice not found");
  try {
    const result = await withProjectWrite(
      actor,
      initial.projectId,
      async (project, session) => {
        const scope = workScope(project);
        const existing = await ContractorPayment.findOne(key).session(session);
        if (existing) return replay(existing, invoiceId, input);

        // The database predicate checks the remaining balance while taking the write.
        const invoice = await ContractorInvoice.findOneAndUpdate(
          {
            ...scope,
            _id: invoiceId,
            status: "approved",
            paidAt: null,
            $expr: {
              $lte: [
                { $ifNull: ["$paidAmountPaise", 0] },
                { $subtract: ["$amountPaise", input.amountPaise] },
              ],
            },
          },
          { $inc: { paidAmountPaise: input.amountPaise } },
          { session, returnDocument: "after" },
        );
        if (!invoice)
          throw new HttpError(
            409,
            "Payment requires an approved invoice and cannot exceed the remaining balance",
          );
        const assignment = await ContractorAssignment.exists({
          ...scope,
          _id: invoice.assignmentId,
          contractorId: invoice.contractorId,
        }).session(session);
        const contractor = await Contractor.findOne({
          organizationId: scope.organizationId,
          _id: invoice.contractorId,
        })
          .select("userId")
          .session(session);
        if (!assignment || !contractor)
          throw new HttpError(
            409,
            "Invoice contractor and assignment are inconsistent",
          );

        const payment = await new ContractorPayment({
          ...input,
          ...key,
          ...scope,
          contractorId: invoice.contractorId,
          assignmentId: invoice.assignmentId,
          invoiceId: invoice._id,
        }).save({ session });
        await new Expense({
          ...scope,
          sourceType: "contractor_payment",
          sourceId: payment._id,
          category: "contractor",
          description: "Payment for invoice " + invoice.invoiceNumber,
          amountPaise: payment.amountPaise,
          expenseDate: payment.paymentDate,
          recordedBy: actor._id,
        }).save({ session });
        await recordActivity(
          actor,
          "contractor_payment.recorded",
          payment,
          session,
        );
        if (invoice.paidAmountPaise === invoice.amountPaise) {
          invoice.paidAt = new Date();
          await invoice.save({ session });
          await recordActivity(
            actor,
            "contractor_invoice.fully_paid",
            invoice,
            session,
          );
        }
        const notified = await notifyContractorPayment(
          scope,
          contractor.userId,
          invoice._id,
          session,
        );
        return {
          payment,
          created: true as const,
          contractorUserId: contractor.userId,
          notified,
        };
      },
    );
    if ("notified" in result && result.notified) {
      const { payment, contractorUserId, notified } = result;
      publishChange("finance", {
        organizationId: payment.organizationId,
        projectId: payment.projectId,
        contractorUserId,
      });
      publishChange("activity", {
        organizationId: payment.organizationId,
        projectId: payment.projectId,
        resourceType: "contractor_payment",
      });
      publishNotifications(payment, notified);
    }
    return { payment: result.payment, created: result.created };
  } catch (error) {
    if (!isDuplicateKey(error)) throw error;
    await requireProject(actor, initial.projectId);
    const existing = await ContractorPayment.findOne(key);
    if (!existing) throw error;
    return replay(existing, invoiceId, input);
  }
}

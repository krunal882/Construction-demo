import type { Types } from "mongoose";
import { ContractorInvoice } from "./models/contractor-invoice.model";
import { ContractorPayment } from "./models/contractor-payment.model";
import { Expense } from "./models/expense.model";
import { Project } from "./models/project.model";
import { User } from "./models/user.model";
import {
  createManualExpense,
  reconcileConsumptionExpenses,
} from "./services/expense.service";
import { recordPayment } from "./services/payment.service";
import { demoProjectRecordId } from "./seed-projects";

const scenarios: Record<string, { group: number; percentages: number[] }> = {
  northfield: { group: 1, percentages: [52, 86, 108, 39] },
  summit: { group: 2, percentages: [64, 88, 46] },
  cedarstone: { group: 3, percentages: [57, 78, 34] },
};

export async function seedFinance(
  slug: string,
  organizationId: Types.ObjectId,
) {
  const scenario = scenarios[slug];
  if (!scenario) return;
  const admin = await User.findOne({
    organizationId,
    email: "admin." + slug + "@example.com",
  }).orFail();
  const historical = await reconcileConsumptionExpenses(organizationId);
  if (historical.issues.length) {
    for (const issue of historical.issues) console.error(issue);
    throw new Error("Historical consumption records require correction");
  }

  for (const [index, utilization] of scenario.percentages.entries()) {
    const projectId = demoProjectRecordId(slug, index);
    const project = await Project.findOne({
      _id: projectId,
      organizationId,
    }).orFail();
    const costs = [
      {
        category: "equipment" as const,
        description: "Mobile crane, hoist and access platform rental",
        percent: Math.floor(utilization * 0.62),
      },
      {
        category: "site_operations" as const,
        description: "Temporary power, hoarding and site compound services",
        percent: utilization - Math.floor(utilization * 0.62),
      },
    ];
    for (const cost of costs) {
      const idempotencyKey = `demo-expense-${slug}-${index}-${cost.category}`;
      if (
        await Expense.exists({
          organizationId,
          recordedBy: admin._id,
          idempotencyKey,
        })
      )
        continue;
      const amountPaise = Number(
        (BigInt(project.budget) * BigInt(cost.percent)) / 100n,
      );
      if (!amountPaise) continue;
      await createManualExpense(admin, {
        projectId: String(projectId),
        category: cost.category,
        description: cost.description,
        amountPaise,
        expenseDate: project.startDate,
        referenceNumber: "",
        idempotencyKey,
      });
    }
  }

  const invoice = await ContractorInvoice.findOne({
    organizationId,
    invoiceNumber: `DEMO-${scenario.group}-1`,
    status: "approved",
  });
  const idempotencyKey = `demo-payment-${slug}-1`;
  if (
    !invoice ||
    (await ContractorPayment.exists({
      organizationId,
      recordedBy: admin._id,
      idempotencyKey,
    }))
  )
    return;
  const outstanding = invoice.amountPaise - invoice.paidAmountPaise;
  const amountPaise =
    slug === "summit"
      ? outstanding
      : Math.min(outstanding, Math.floor(invoice.amountPaise / 2));
  if (amountPaise > 0)
    await recordPayment(admin, invoice.id, {
      amountPaise,
      paymentMethod: "bank_transfer",
      paymentDate: invoice.approvedAt ?? invoice.submittedAt,
      referenceNumber: `DEMO-TRANSFER-${scenario.group}`,
      notes: "Fictional payment for the verified work stage.",
      idempotencyKey,
    });
}

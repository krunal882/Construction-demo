import type { RequestHandler } from "express";
import { HttpError } from "../middleware/error.middleware";
import { Contractor } from "../models/contractor.model";
import { ContractorInvoice } from "../models/contractor-invoice.model";
import { ContractorPayment } from "../models/contractor-payment.model";
import { Expense } from "../models/expense.model";
import { Project } from "../models/project.model";
import { User } from "../models/user.model";
import { dashboard } from "../services/dashboard.service";
import {
  createManualExpense,
  voidManualExpense,
} from "../services/expense.service";
import {
  financialSummaries,
  reportProjects,
} from "../services/financial-summary.service";
import { operationProjectScope } from "../services/operations-access.service";
import { paymentScope, recordPayment } from "../services/payment.service";
import { actorOf } from "../services/project-access.service";
import {
  expenseList,
  expenseVoidInput,
  financialDateRange,
  financeScope,
  manualExpenseInput,
  paymentInput,
  paymentList,
} from "../utils/finance-validation";
import { idParams, noQuery } from "../utils/project-validation";
import { pageInfo, searchPattern } from "../utils/validation";

type ExpenseRecord = InstanceType<typeof Expense>;
type PaymentRecord = InstanceType<typeof ContractorPayment>;

async function presentExpenses(rows: ExpenseRecord[]) {
  const orgIds = rows.map((row) => row.organizationId);
  const [projects, users] = await Promise.all([
    Project.find({
      _id: { $in: rows.map((row) => row.projectId) },
      organizationId: { $in: orgIds },
    })
      .select("name")
      .lean(),
    User.find({
      _id: { $in: rows.map((row) => row.recordedBy) },
      organizationId: { $in: orgIds },
    })
      .select("name")
      .lean(),
  ]);
  const names = new Map(
    projects.map((project) => [String(project._id), project.name]),
  );
  const recorders = new Map(users.map((user) => [String(user._id), user.name]));
  return rows.map((row) => ({
    id: row.id,
    organizationId: row.organizationId,
    projectId: row.projectId,
    projectName: names.get(String(row.projectId)),
    category: row.category,
    sourceType: row.sourceType,
    sourceId: row.sourceId,
    description: row.description,
    amountPaise: row.amountPaise,
    expenseDate: row.expenseDate,
    referenceNumber: row.referenceNumber,
    recordedBy: row.recordedBy,
    recordedByName: recorders.get(String(row.recordedBy)),
    createdAt: row.createdAt,
    voidedAt: row.voidedAt,
    voidedBy: row.voidedBy,
    voidReason: row.voidReason,
  }));
}

async function presentPayments(rows: PaymentRecord[]) {
  const orgIds = rows.map((row) => row.organizationId);
  const [projects, contractors, invoices] = await Promise.all([
    Project.find({
      _id: { $in: rows.map((row) => row.projectId) },
      organizationId: { $in: orgIds },
    })
      .select("name")
      .lean(),
    Contractor.find({
      _id: { $in: rows.map((row) => row.contractorId) },
      organizationId: { $in: orgIds },
    })
      .select("companyName")
      .lean(),
    ContractorInvoice.find({
      _id: { $in: rows.map((row) => row.invoiceId) },
      organizationId: { $in: orgIds },
    })
      .select("invoiceNumber amountPaise")
      .lean(),
  ]);
  const names = new Map(
    projects.map((project) => [String(project._id), project.name]),
  );
  const companies = new Map(
    contractors.map((contractor) => [
      String(contractor._id),
      contractor.companyName,
    ]),
  );
  const references = new Map(
    invoices.map((invoice) => [String(invoice._id), invoice]),
  );
  return rows.map((row) => ({
    id: row.id,
    organizationId: row.organizationId,
    projectId: row.projectId,
    projectName: names.get(String(row.projectId)),
    contractorId: row.contractorId,
    contractorName: companies.get(String(row.contractorId)),
    assignmentId: row.assignmentId,
    invoiceId: row.invoiceId,
    invoiceNumber: references.get(String(row.invoiceId))?.invoiceNumber,
    invoiceAmountPaise: references.get(String(row.invoiceId))?.amountPaise,
    amountPaise: row.amountPaise,
    paymentDate: row.paymentDate,
    paymentMethod: row.paymentMethod,
    referenceNumber: row.referenceNumber,
    notes: row.notes,
    recordedBy: row.recordedBy,
    createdAt: row.createdAt,
  }));
}

export const listExpenses: RequestHandler = async (req, res) => {
  const {
    organizationId,
    projectId,
    page,
    limit,
    search,
    order,
    sort,
    from,
    to,
    status,
    ...filters
  } = expenseList.parse(req.query);
  const scope = await operationProjectScope(
    actorOf(req),
    projectId,
    organizationId,
  );
  const pattern = searchPattern(search);
  const filter = {
    ...scope,
    ...filters,
    ...(from || to ? { expenseDate: financialDateRange(from, to) } : {}),
    ...(status ? { voidedAt: { $exists: status === "voided" } } : {}),
    ...(search
      ? { $or: [{ description: pattern }, { referenceNumber: pattern }] }
      : {}),
  };
  const [rows, total] = await Promise.all([
    Expense.find(filter)
      .sort({ [sort]: order, _id: order })
      .skip((page - 1) * limit)
      .limit(limit),
    Expense.countDocuments(filter),
  ]);
  res.json({
    success: true,
    data: await presentExpenses(rows),
    pagination: pageInfo(page, limit, total),
  });
};

export const getExpense: RequestHandler = async (req, res) => {
  const { id } = idParams.parse(req.params);
  noQuery.parse(req.query);
  const expense = await Expense.findOne({
    ...(await operationProjectScope(actorOf(req))),
    _id: id,
  });
  if (!expense) throw new HttpError(404, "Expense not found");
  const [data] = await presentExpenses([expense]);
  res.json({ success: true, data });
};

export const addExpense: RequestHandler = async (req, res) => {
  noQuery.parse(req.query);
  const { expense, created } = await createManualExpense(
    actorOf(req),
    manualExpenseInput.parse(req.body),
  );
  const [data] = await presentExpenses([expense]);
  res.status(created ? 201 : 200).json({ success: true, data });
};

export const voidExpense: RequestHandler = async (req, res) => {
  const { id } = idParams.parse(req.params);
  noQuery.parse(req.query);
  const { reason } = expenseVoidInput.parse(req.body);
  const updated = await voidManualExpense(actorOf(req), id, reason);
  const [data] = await presentExpenses([updated]);
  res.json({ success: true, data });
};

export const addInvoicePayment: RequestHandler = async (req, res) => {
  const { id } = idParams.parse(req.params);
  noQuery.parse(req.query);
  const { payment, created } = await recordPayment(
    actorOf(req),
    id,
    paymentInput.parse(req.body),
  );
  const [data] = await presentPayments([payment]);
  res.status(created ? 201 : 200).json({ success: true, data });
};

async function payments(
  req: Parameters<RequestHandler>[0],
  res: Parameters<RequestHandler>[1],
  invoiceId?: string,
) {
  const {
    organizationId,
    projectId,
    contractorId,
    page,
    limit,
    search,
    order,
    sort,
    from,
    to,
  } = paymentList.parse(req.query);
  const scope = await paymentScope(actorOf(req), projectId, organizationId);
  const invoice = invoiceId
    ? await ContractorInvoice.findOne({ ...scope, _id: invoiceId }).select(
        "_id organizationId projectId contractorId",
      )
    : null;
  if (invoiceId && !invoice) throw new HttpError(404, "Invoice not found");
  const base = invoice
    ? {
        organizationId: invoice.organizationId,
        projectId: invoice.projectId,
        contractorId: invoice.contractorId,
      }
    : scope;
  const pattern = searchPattern(search);
  const matchingInvoices =
    search && !invoiceId
      ? (
          await ContractorInvoice.find({ ...scope, invoiceNumber: pattern })
            .select("_id")
            .lean()
        ).map((row) => row._id)
      : [];
  const filter = {
    $and: [
      base,
      {
        ...(invoiceId ? { invoiceId } : {}),
        ...(contractorId ? { contractorId } : {}),
        ...(from || to ? { paymentDate: financialDateRange(from, to) } : {}),
        ...(search
          ? {
              $or: [
                { referenceNumber: pattern },
                { notes: pattern },
                { invoiceId: { $in: matchingInvoices } },
              ],
            }
          : {}),
      },
    ],
  };
  const [rows, total] = await Promise.all([
    ContractorPayment.find(filter)
      .sort({ [sort]: order, _id: order })
      .skip((page - 1) * limit)
      .limit(limit),
    ContractorPayment.countDocuments(filter),
  ]);
  res.json({
    success: true,
    data: await presentPayments(rows),
    pagination: pageInfo(page, limit, total),
  });
}

export const listPayments: RequestHandler = (req, res) => payments(req, res);
export const listInvoicePayments: RequestHandler = (req, res) =>
  payments(req, res, idParams.parse(req.params).id);

export const listFinancialSummaries: RequestHandler = async (req, res) => {
  const projects = await reportProjects(
    actorOf(req),
    financeScope.parse(req.query),
  );
  res.json({ success: true, data: await financialSummaries(projects) });
};

export const getFinancialSummary: RequestHandler = async (req, res) => {
  noQuery.parse(req.query);
  const { id } = idParams.parse(req.params);
  const projects = await reportProjects(actorOf(req), { projectId: id });
  const [data] = await financialSummaries(projects);
  res.json({ success: true, data });
};

export const getDashboard: RequestHandler = async (req, res) => {
  res.json({
    success: true,
    data: await dashboard(actorOf(req), financeScope.parse(req.query)),
  });
};

export const manualCategories = [
  "labour",
  "equipment",
  "transport",
  "site_operations",
  "miscellaneous",
] as const;
export const expenseCategories = [
  "material",
  "contractor",
  ...manualCategories,
];
export const expenseSources = [
  "material_consumption",
  "contractor_payment",
  "manual",
] as const;
export const paymentMethods = [
  "bank_transfer",
  "cash",
  "cheque",
  "other",
] as const;

export type Expense = {
  id: string;
  projectId: string;
  projectName?: string;
  amountPaise: number;
  category: string;
  sourceType: (typeof expenseSources)[number];
  description: string;
  expenseDate: string;
  recordedByName?: string;
  referenceNumber?: string;
  voidedAt?: string;
  voidReason?: string;
};
export type Payment = {
  id: string;
  projectId: string;
  projectName?: string;
  contractorName?: string;
  invoiceId: string;
  invoiceNumber?: string;
  invoiceAmountPaise?: number;
  amountPaise: number;
  paymentDate: string;
  paymentMethod: string;
  referenceNumber: string;
  notes: string;
};
export type FinancialSummary = {
  id: string;
  projectName: string;
  organizationId: string;
  budgetPaise: number;
  actualExpensesPaise: number;
  materialExpensesPaise: number;
  contractorExpensesPaise: number;
  otherExpensesPaise: number;
  outstandingInvoicesPaise: number;
  remainingBudgetPaise: number;
  projectedCommittedCostPaise: number;
  utilizationPercentage: number | null;
  overBudget: boolean;
  overBudgetPaise: number;
  categories: { category: string; amountPaise: number }[];
};

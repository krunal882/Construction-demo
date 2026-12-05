import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  LinearProgress,
  Paper,
  Stack,
  Tab,
  Tabs,
  TextField,
  Typography,
} from "@mui/material";
import { DataGrid, type GridColDef } from "@mui/x-data-grid";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import { api, apiError, getData } from "../../api/client";
import { PageHeader } from "../../components/Controls";
import {
  OrganizationPicker,
  type OrganizationOption,
} from "../../components/OrganizationPicker";
import { useAuth } from "../../context/AuthContext";
import {
  expenseCategories,
  expenseSources,
  type Expense,
  type FinancialSummary,
  type Payment,
} from "../../types/finance";
import type { Invoice, PickerRecord } from "../../types/operations";
import { budgetText, workDate, workLabel } from "../../types/work";
import {
  allDates,
  DateFilters,
  OperationsPicker,
  OperationsTable,
  SelectFilter,
} from "../operations/OperationsTable";
import { ProjectPicker, type ProjectOption } from "../projects/ProjectPicker";
import {
  ManualExpenseDialog,
  RecordPaymentDialog,
  refreshFinancialQueries,
} from "./FinanceForms";

export function BudgetStatus({ summary }: { summary: FinancialSummary }) {
  if (summary.overBudget)
    return <Chip size="small" color="error" label="Over budget" />;
  if (!summary.budgetPaise)
    return <Chip size="small" label="No budget allocated" />;
  if (summary.actualExpensesPaise / summary.budgetPaise >= 0.8)
    return <Chip size="small" color="warning" label="Near limit" />;
  return (
    <Chip
      size="small"
      color="success"
      variant="outlined"
      label="Within budget"
    />
  );
}

function BudgetUtilization({ summary }: { summary: FinancialSummary }) {
  const utilization = summary.utilizationPercentage;
  return (
    <Stack
      spacing={0.5}
      sx={{ minWidth: 90, justifyContent: "center", height: "100%" }}
    >
      <Typography variant="caption">
        {utilization === null ? "—" : utilization + "%"}
      </Typography>
      <LinearProgress
        variant="determinate"
        value={Math.min(100, utilization ?? 0)}
        color={
          summary.overBudget
            ? "error"
            : utilization !== null && utilization >= 80
              ? "warning"
              : "primary"
        }
        aria-label={summary.projectName + " budget utilization"}
      />
    </Stack>
  );
}

const budgetColumns: GridColDef<FinancialSummary>[] = [
  {
    field: "projectName",
    headerName: "Project",
    minWidth: 190,
    flex: 1,
    renderCell: ({ row }) => (
      <Button component={Link} to={`/projects/${row.id}?tab=financials`}>
        {row.projectName}
      </Button>
    ),
  },
  {
    field: "budgetPaise",
    headerName: "Estimated budget",
    width: 155,
    valueFormatter: budgetText,
  },
  {
    field: "actualExpensesPaise",
    headerName: "Actual expenses",
    width: 150,
    valueFormatter: budgetText,
  },
  {
    field: "outstandingInvoicesPaise",
    headerName: "Outstanding invoices",
    width: 170,
    valueFormatter: budgetText,
  },
  {
    field: "remainingBudgetPaise",
    headerName: "Remaining budget",
    width: 155,
    valueFormatter: budgetText,
  },
  {
    field: "utilizationPercentage",
    headerName: "Utilization",
    width: 120,
    renderCell: ({ row }) => <BudgetUtilization summary={row} />,
  },
  {
    field: "overBudget",
    headerName: "Budget status",
    width: 155,
    renderCell: ({ row }) => <BudgetStatus summary={row} />,
  },
];

function BudgetTable({
  organizationId,
  projectId,
}: {
  organizationId?: string;
  projectId?: string;
}) {
  const params = { organizationId, projectId };
  const budgets = useQuery({
    queryKey: ["finance", "summaries", params],
    queryFn: async ({ signal }) =>
      (
        await api.get<{ data: FinancialSummary[] }>("/financial-summary", {
          params,
          signal,
        })
      ).data.data,
  });
  return (
    <Stack spacing={1}>
      {budgets.error && (
        <Alert severity="error">{apiError(budgets.error)}</Alert>
      )}
      <Box
        sx={{
          minHeight: 240,
          maxHeight: 630,
          display: "flex",
          flexDirection: "column",
        }}
      >
        <DataGrid
          aria-label="Project budgets"
          rows={budgets.error ? [] : (budgets.data ?? [])}
          columns={budgetColumns}
          loading={budgets.isFetching}
          disableRowSelectionOnClick
          pageSizeOptions={[10, 25]}
          initialState={{
            pagination: { paginationModel: { page: 0, pageSize: 10 } },
          }}
        />
      </Box>
    </Stack>
  );
}

function ExpenseDetails({
  expense,
  canManage,
  onClose,
}: {
  expense: Expense;
  canManage: boolean;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const [reason, setReason] = useState("");
  const [confirm, setConfirm] = useState(false);
  const detail = useQuery({
    queryKey: ["finance", "expense", expense.id],
    queryFn: ({ signal }) =>
      getData<Expense>("/expenses/" + expense.id, signal),
  });
  const row = detail.error ? undefined : (detail.data ?? expense);
  const voidExpense = useMutation({
    mutationFn: () => api.post("/expenses/" + expense.id + "/void", { reason }),
    onSuccess: async () => {
      await refreshFinancialQueries(client);
      setConfirm(false);
    },
  });
  return (
    <Dialog
      open
      fullWidth
      maxWidth="sm"
      aria-labelledby="expense-details-title"
      onClose={voidExpense.isPending ? undefined : onClose}
    >
      <DialogTitle id="expense-details-title">Expense details</DialogTitle>
      <DialogContent dividers>
        {detail.error && (
          <Alert severity="error">{apiError(detail.error)}</Alert>
        )}
        {row && (
          <Stack spacing={1.25}>
            <Typography variant="subtitle1">{row.description}</Typography>
            <Typography variant="body2">
              {row.projectName} · {workDate(row.expenseDate)}
            </Typography>
            <Typography variant="body2">
              {workLabel(row.category)} · {workLabel(row.sourceType)}
            </Typography>
            <Typography variant="body2">
              {budgetText(row.amountPaise)}
            </Typography>
            {row.referenceNumber && (
              <Typography variant="body2">
                Reference {row.referenceNumber}
              </Typography>
            )}
            {row.recordedByName && (
              <Typography variant="body2">
                Recorded by {row.recordedByName}
              </Typography>
            )}
            {row.voidedAt && (
              <Alert severity="info">
                Voided {workDate(row.voidedAt)}. {row.voidReason}
              </Alert>
            )}
            {voidExpense.error && (
              <Alert severity="error">{apiError(voidExpense.error)}</Alert>
            )}
            {confirm && (
              <TextField
                label="Reason for voiding"
                value={reason}
                multiline
                slotProps={{ htmlInput: { maxLength: 500 } }}
                onChange={(event) => setReason(event.target.value)}
              />
            )}
          </Stack>
        )}
      </DialogContent>
      <DialogActions>
        <Button disabled={voidExpense.isPending} onClick={onClose}>
          Close
        </Button>
        {canManage && row?.sourceType === "manual" && !row.voidedAt && (
          <Button
            color="error"
            onClick={() => (confirm ? voidExpense.mutate() : setConfirm(true))}
            disabled={confirm && reason.trim().length < 5}
            loading={voidExpense.isPending}
          >
            {confirm ? "Confirm void" : "Void expense"}
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
}

function ExpenseTable({
  projectId,
  projectName,
  organizationId,
  canManage,
}: {
  projectId?: string;
  projectName?: string;
  organizationId?: string;
  canManage: boolean;
}) {
  const [category, setCategory] = useState("");
  const [source, setSource] = useState("");
  const [dates, setDates] = useState(allDates);
  const [selected, setSelected] = useState<Expense | null>(null);
  const [adding, setAdding] = useState(false);
  const columns: GridColDef<Expense>[] = [
    {
      field: "expenseDate",
      headerName: "Date",
      width: 125,
      valueFormatter: workDate,
    },
    {
      field: "description",
      headerName: "Description",
      minWidth: 235,
      flex: 1,
      renderCell: ({ row }) => (
        <Button onClick={() => setSelected(row)} sx={{ textAlign: "left" }}>
          {row.description}
        </Button>
      ),
    },
    {
      field: "projectName",
      headerName: "Project",
      minWidth: 165,
      flex: 1,
      sortable: false,
    },
    {
      field: "category",
      headerName: "Category",
      width: 130,
      valueFormatter: workLabel,
    },
    {
      field: "sourceType",
      headerName: "Source",
      width: 175,
      valueFormatter: workLabel,
    },
    {
      field: "amountPaise",
      headerName: "Amount",
      width: 135,
      valueFormatter: budgetText,
    },
    {
      field: "recordedByName",
      headerName: "Recorded by",
      width: 145,
      sortable: false,
    },
    {
      field: "voidedAt",
      headerName: "Status",
      width: 105,
      sortable: false,
      renderCell: ({ row }) => (
        <Chip
          size="small"
          label={row.voidedAt ? "Voided" : "Recorded"}
          variant="outlined"
        />
      ),
    },
  ];
  return (
    <Stack spacing={1.5}>
      {canManage && (
        <Button
          onClick={() => setAdding(true)}
          variant="contained"
          sx={{ alignSelf: "flex-start" }}
        >
          Add manual expense
        </Button>
      )}
      <OperationsTable
        label="Expenses"
        path="/expenses"
        queryGroup="finance"
        columns={columns}
        initialSort="expenseDate"
        searchLabel="Description or reference"
        statusOptions={["recorded", "voided"]}
        params={{
          projectId,
          organizationId,
          category: category || undefined,
          sourceType: source || undefined,
          from: dates.from || undefined,
          to: dates.to || undefined,
        }}
        extraFilters={
          <>
            <SelectFilter
              label="Category"
              options={expenseCategories}
              value={category}
              onChange={setCategory}
            />
            <SelectFilter
              label="Source"
              options={expenseSources}
              value={source}
              onChange={setSource}
            />
            <DateFilters value={dates} onChange={setDates} />
          </>
        }
      />
      {adding && (
        <ManualExpenseDialog
          project={
            projectId && projectName
              ? { id: projectId, name: projectName }
              : undefined
          }
          onClose={() => setAdding(false)}
        />
      )}
      {selected && (
        <ExpenseDetails
          expense={selected}
          canManage={canManage}
          onClose={() => setSelected(null)}
        />
      )}
    </Stack>
  );
}

export function PaymentTable({
  invoiceId,
  projectId,
  organizationId,
}: {
  invoiceId?: string;
  projectId?: string;
  organizationId?: string;
}) {
  const [contractor, setContractor] = useState<PickerRecord | null>(null);
  const [dates, setDates] = useState(allDates);
  const common: GridColDef<Payment>[] = [
    {
      field: "paymentDate",
      headerName: "Date",
      width: 125,
      valueFormatter: workDate,
    },
    {
      field: "amountPaise",
      headerName: "Payment amount",
      width: 150,
      valueFormatter: budgetText,
    },
    {
      field: "paymentMethod",
      headerName: "Method",
      width: 130,
      valueFormatter: workLabel,
    },
    {
      field: "referenceNumber",
      headerName: "Payment reference",
      minWidth: 150,
      flex: 1,
    },
  ];
  const columns: GridColDef<Payment>[] = invoiceId
    ? [
        ...common,
        {
          field: "notes",
          headerName: "Notes",
          minWidth: 140,
          flex: 1,
          sortable: false,
        },
      ]
    : [
        {
          field: "contractorName",
          headerName: "Contractor",
          minWidth: 175,
          flex: 1,
          sortable: false,
        },
        {
          field: "projectName",
          headerName: "Project",
          minWidth: 170,
          flex: 1,
          sortable: false,
        },
        {
          field: "invoiceNumber",
          headerName: "Invoice",
          width: 145,
          sortable: false,
          renderCell: ({ row }) => (
            <Button
              component={Link}
              to={`/projects/${row.projectId}?tab=invoices&invoiceId=${row.invoiceId}`}
            >
              {row.invoiceNumber}
            </Button>
          ),
        },
        {
          field: "invoiceAmountPaise",
          headerName: "Approved invoice",
          width: 155,
          valueFormatter: budgetText,
          sortable: false,
        },
        ...common,
      ];
  return (
    <OperationsTable
      path={invoiceId ? "/invoices/" + invoiceId + "/payments" : "/payments"}
      queryGroup="finance"
      label={invoiceId ? "Payment history" : "Contractor payments"}
      columns={columns}
      initialSort="paymentDate"
      searchLabel={!invoiceId ? "Invoice, reference or notes" : undefined}
      params={{
        organizationId,
        projectId,
        contractorId: contractor?.id,
        from: dates.from || undefined,
        to: dates.to || undefined,
      }}
      extraFilters={
        !invoiceId && (
          <>
            <OperationsPicker
              path="/contractors"
              label="Contractor"
              params={{ organizationId, projectId }}
              value={contractor}
              onChange={setContractor}
            />
            <DateFilters value={dates} onChange={setDates} />
          </>
        )
      }
    />
  );
}

function ChooseInvoice({
  projectId,
  onClose,
}: {
  projectId?: string;
  onClose: () => void;
}) {
  const [chosen, setChosen] = useState<PickerRecord | null>(null);
  const [record, setRecord] = useState(false);
  const detail = useQuery({
    queryKey: ["operations", "invoice", chosen?.id],
    queryFn: ({ signal }) =>
      getData<Invoice>("/invoices/" + chosen?.id, signal),
    enabled: !!chosen,
  });

  if (record && detail.data)
    return <RecordPaymentDialog invoice={detail.data} onClose={onClose} />;
  return (
    <Dialog open fullWidth maxWidth="sm" onClose={onClose}>
      <DialogTitle>Choose an approved invoice</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={1.5}>
          <OperationsPicker
            path="/invoices"
            label="Approved invoice"
            value={chosen}
            onChange={setChosen}
            params={{ projectId, status: "approved" }}
          />
          {detail.error && (
            <Alert severity="error">{apiError(detail.error)}</Alert>
          )}
          {detail.data && (
            <Typography variant="body2">
              Remaining payable {budgetText(detail.data.outstandingAmountPaise)}
            </Typography>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button
          variant="contained"
          disabled={
            !detail.data ||
            detail.isFetching ||
            detail.data.outstandingAmountPaise < 1
          }
          onClick={() => setRecord(true)}
        >
          Continue
        </Button>
      </DialogActions>
    </Dialog>
  );
}

export function ProjectFinancials({
  project,
  canManage,
}: {
  project: ProjectOption;
  canManage: boolean;
}) {
  const summary = useQuery({
    queryKey: ["finance", "summary", project.id],
    queryFn: ({ signal }) =>
      getData<FinancialSummary>(
        "/projects/" + project.id + "/financial-summary",
        signal,
      ),
  });
  return (
    <Stack spacing={2}>
      {summary.isPending && (
        <LinearProgress aria-label="Loading financial summary" />
      )}
      {summary.error && (
        <Alert severity="error">{apiError(summary.error)}</Alert>
      )}
      {summary.data && !summary.error && (
        <Stack spacing={2}>
          {summary.data.overBudget && (
            <Alert severity="warning">
              This project is over budget by{" "}
              {budgetText(summary.data.overBudgetPaise)}.
            </Alert>
          )}
          <Paper variant="outlined" sx={{ p: 2 }}>
            <Stack
              direction="row"
              sx={{
                justifyContent: "space-between",
                alignItems: "center",
                gap: 1,
              }}
            >
              <Typography variant="h6">Budget summary</Typography>
              <BudgetStatus summary={summary.data} />
            </Stack>
            <Box
              component="dl"
              className="grid gap-3 py-3 sm:grid-cols-2 lg:grid-cols-3"
            >
              {(
                [
                  ["Estimated budget", summary.data.budgetPaise],
                  ["Actual expenses", summary.data.actualExpensesPaise],
                  [
                    "Outstanding invoices",
                    summary.data.outstandingInvoicesPaise,
                  ],
                  ["Remaining budget", summary.data.remainingBudgetPaise],
                  [
                    "Actual and committed cost",
                    summary.data.projectedCommittedCostPaise,
                  ],
                ] as const
              ).map(([key, value]) => (
                <div key={key}>
                  <Typography
                    component="dt"
                    variant="body2"
                    color="text.secondary"
                  >
                    {key}
                  </Typography>
                  <Typography component="dd" variant="subtitle2">
                    {budgetText(value)}
                  </Typography>
                </div>
              ))}
            </Box>
            <BudgetUtilization summary={summary.data} />
          </Paper>
          <Paper variant="outlined" sx={{ p: 2 }}>
            <Typography variant="subtitle1">Expense breakdown</Typography>
            <Stack direction="row" sx={{ gap: 1, flexWrap: "wrap", mt: 1 }}>
              {summary.data.categories
                .filter((item) => item.amountPaise > 0)
                .map((item) => (
                  <Chip
                    key={item.category}
                    variant="outlined"
                    label={
                      workLabel(item.category) +
                      " " +
                      budgetText(item.amountPaise)
                    }
                  />
                ))}
              {!summary.data.actualExpensesPaise && (
                <Typography variant="body2" color="text.secondary">
                  No recorded expenses.
                </Typography>
              )}
            </Stack>
          </Paper>
        </Stack>
      )}
      <Typography component="h3" variant="subtitle1">
        Recent expenses
      </Typography>
      <ExpenseTable
        projectId={project.id}
        projectName={project.name}
        canManage={canManage}
      />
    </Stack>
  );
}

export function FinanceWorkspace() {
  const { user } = useAuth();
  const [tab, setTab] = useState("expenses");
  const [organization, setOrganization] = useState<OrganizationOption | null>(
    null,
  );
  const [project, setProject] = useState<ProjectOption | null>(null);
  const [payment, setPayment] = useState(false);
  const canManage =
    user?.role === "organization_admin" || user?.role === "project_manager";
  return (
    <Stack spacing={2}>
      <PageHeader
        title="Expenses"
        description="Project costs, contractor payments and budget utilization"
      />
      <div className="grid gap-3 sm:grid-cols-2">
        {user?.role === "super_admin" && (
          <OrganizationPicker
            value={organization}
            onChange={(value) => {
              setOrganization(value);
              setProject(null);
            }}
          />
        )}
        <ProjectPicker
          value={project}
          onChange={setProject}
          organizationId={organization?._id}
        />
      </div>
      <Tabs
        value={tab}
        onChange={(_event, value: string) => setTab(value)}
        variant="scrollable"
        aria-label="Finance"
      >
        <Tab label="Expenses" value="expenses" />
        <Tab label="Contractor payments" value="payments" />
        <Tab label="Project budgets" value="budgets" />
      </Tabs>
      {tab === "expenses" && (
        <ExpenseTable
          projectId={project?.id}
          projectName={project?.name}
          organizationId={organization?._id}
          canManage={canManage}
        />
      )}
      {tab === "payments" && (
        <>
          {canManage && (
            <Button
              onClick={() => setPayment(true)}
              variant="contained"
              sx={{ alignSelf: "flex-start" }}
            >
              Record payment
            </Button>
          )}
          <PaymentTable
            key={`${organization?._id ?? ""}-${project?.id ?? ""}`}
            projectId={project?.id}
            organizationId={organization?._id}
          />
        </>
      )}
      {tab === "budgets" && (
        <BudgetTable
          projectId={project?.id}
          organizationId={organization?._id}
        />
      )}
      {payment && (
        <ChooseInvoice
          projectId={project?.id}
          onClose={() => setPayment(false)}
        />
      )}
    </Stack>
  );
}

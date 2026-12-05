import { PaymentTable } from "../finance/FinanceWorkspace";
import { RecordPaymentDialog } from "../finance/FinanceForms";
import { useSearchParams } from "react-router";
import { DocumentsWorkspace } from "../collaboration/DocumentsWorkspace";
import {
  Alert,
  Button,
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
import type { GridColDef } from "@mui/x-data-grid";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useParams } from "react-router";
import { apiError, getData } from "../../api/client";
import { saveWork, workList } from "../../api/project-work";
import { PageHeader } from "../../components/Controls";
import {
  OrganizationPicker,
  type OrganizationOption,
} from "../../components/OrganizationPicker";
import { useAuth } from "../../context/AuthContext";
import {
  assignmentStatuses,
  invoiceStatuses,
  type Assignment,
  type Contractor,
  type Invoice,
  type PickerRecord,
} from "../../types/operations";
import { budgetText, workDate, type Project } from "../../types/work";
import { ProjectPicker, type ProjectOption } from "../projects/ProjectPicker";
import {
  AssignmentEditor,
  ContractorEditor,
  InvoiceEditor,
  ProgressDialog,
} from "./ContractorForms";
import { OperationDialog } from "./OperationDialog";
import {
  allDates,
  dateParams,
  DateFilters,
  OperationsPicker,
  OperationsTable,
  OpsRowActions,
  StatusChip,
} from "./OperationsTable";

function ContractorStatusDialog({
  record,
  onClose,
}: {
  record: Contractor;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const save = useMutation({
    mutationFn: () =>
      saveWork("patch", `/contractors/${record.id}/status`, {
        isActive: !record.isActive,
      }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ["operations"] });
      onClose();
    },
  });
  const action = record.isActive ? "Deactivate" : "Activate";
  return (
    <OperationDialog
      title={`${action} ${record.companyName}`}
      action={action}
      pending={save.isPending}
      error={save.error ? apiError(save.error) : undefined}
      onClose={onClose}
      onSubmit={() => save.mutate()}
    >
      <Typography variant="body2">
        {record.isActive
          ? "New contractor submissions will be blocked. Existing histories will remain available."
          : "This contractor will be eligible for new work and submissions."}
      </Typography>
    </OperationDialog>
  );
}

export function ContractorAssignmentsPanel({
  contractor,
  project,
  progressOnly = false,
}: {
  contractor?: Contractor;
  project?: Project;
  progressOnly?: boolean;
}) {
  const { user } = useAuth();
  const [selectedProject, setProject] = useState<ProjectOption | null>(null);
  const [selectedContractor, setContractor] = useState<PickerRecord | null>(
    null,
  );
  const [editor, setEditor] = useState<Assignment | "new" | null>(null);
  const [progress, setProgress] = useState<Assignment | null>(null);
  const [invoice, setInvoice] = useState<Assignment | null>(null);
  const own = user?.role === "contractor";
  const manage =
    user?.role === "organization_admin" || user?.role === "project_manager";
  const columns: GridColDef<Assignment>[] = [
    { field: "title", headerName: "Work assignment", minWidth: 175, flex: 1 },
    {
      field: "companyName",
      headerName: "Contractor",
      minWidth: 165,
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
      field: "expectedCompletionDate",
      headerName: "Expected completion",
      width: 150,
      valueFormatter: (value: string) => workDate(value),
    },
    {
      field: "progress",
      headerName: "Progress",
      width: 105,
      renderCell: ({ row }) => (
        <Stack sx={{ height: "100%", justifyContent: "center" }}>
          <Typography variant="caption">{row.progress}%</Typography>
          <LinearProgress
            variant="determinate"
            value={row.progress}
            aria-label={`Progress for ${row.title}`}
          />
        </Stack>
      ),
    },
    ...(user?.role === "site_engineer"
      ? []
      : [
          {
            field: "agreedAmountPaise",
            headerName: "Agreed cost",
            width: 125,
            sortable: false,
            valueFormatter: (value?: number) =>
              value === undefined ? "—" : budgetText(value),
          },
        ]),
    {
      field: "status",
      headerName: "Status",
      width: 130,
      sortable: false,
      renderCell: ({ row }) => <StatusChip value={row.status} />,
    },
    {
      field: "actions",
      headerName: "Actions",
      width: own ? 245 : 172,
      sortable: false,
      renderCell: ({ row, tabIndex }) => (
        <OpsRowActions>
          <Button
            tabIndex={tabIndex}
            aria-label={`Progress for ${row.title}`}
            onClick={() => setProgress(row)}
          >
            Progress
          </Button>
          {manage && !progressOnly && (
            <Button
              tabIndex={tabIndex}
              aria-label={`Edit ${row.title}`}
              onClick={() => setEditor(row)}
            >
              Edit
            </Button>
          )}
          {own &&
            !progressOnly &&
            row.contractorActive &&
            ["in_progress", "completed"].includes(row.status) && (
              <Button
                tabIndex={tabIndex}
                aria-label={`Submit invoice for ${row.title}`}
                onClick={() => setInvoice(row)}
              >
                Submit invoice
              </Button>
            )}
        </OpsRowActions>
      ),
    },
  ];
  return (
    <Stack spacing={2}>
      {manage && !progressOnly && contractor?.isActive !== false && (
        <Button
          variant="contained"
          sx={{ alignSelf: "flex-start" }}
          onClick={() => setEditor("new")}
        >
          Add work assignment
        </Button>
      )}
      <OperationsTable
        label={progressOnly ? "Assignment progress" : "Contractor assignments"}
        path="/contractor-assignments"
        columns={columns}
        searchLabel="Assignment title"
        statusOptions={assignmentStatuses}
        initialSort="title"
        initialOrder="asc"
        params={{
          projectId: project?.id ?? selectedProject?.id,
          contractorId: contractor?.id ?? selectedContractor?.id,
        }}
        extraFilters={
          <>
            {!project && !own && (
              <ProjectPicker value={selectedProject} onChange={setProject} />
            )}
            {!contractor && !own && (
              <OperationsPicker
                path="/contractors"
                label="Contractor"
                value={selectedContractor}
                onChange={setContractor}
              />
            )}
          </>
        }
      />
      {editor && (
        <AssignmentEditor
          record={editor === "new" ? undefined : editor}
          project={project ?? selectedProject ?? undefined}
          contractor={contractor ?? selectedContractor ?? undefined}
          onClose={() => setEditor(null)}
        />
      )}
      {progress && (
        <ProgressDialog
          assignment={progress}
          onClose={() => setProgress(null)}
        />
      )}
      {invoice && (
        <InvoiceEditor assignment={invoice} onClose={() => setInvoice(null)} />
      )}
    </Stack>
  );
}

export function ContractorInvoicesPanel({
  contractor,
  projectId,
}: {
  contractor?: Contractor;
  projectId?: string;
}) {
  const { user } = useAuth();
  const [project, setProject] = useState<ProjectOption | null>(null);
  const [assignment, setAssignment] = useState<PickerRecord | null>(null);
  const [dates, setDates] = useState(allDates);
  const [search, setSearch] = useSearchParams();
  const id = search.get("invoiceId");
  const [recordingPayment, setRecordingPayment] = useState(false);
  const canRecordPayment =
    user?.role === "organization_admin" || user?.role === "project_manager";
  function setSelected(invoiceId: string | null) {
    setSearch(
      (previous) => {
        const next = new URLSearchParams(previous);
        if (invoiceId) next.set("invoiceId", invoiceId);
        else next.delete("invoiceId");
        return next;
      },
      { replace: true },
    );
  }
  const detail = useQuery({
    queryKey: ["operations", "invoice", id],
    queryFn: ({ signal }) => getData<Invoice>("/invoices/" + id, signal),
    enabled: !!id,
  });
  const selected = detail.isError ? undefined : detail.data;
  const columns: GridColDef<Invoice>[] = [
    {
      field: "invoiceNumber",
      headerName: "Invoice",
      minWidth: 150,
      flex: 1,
      renderCell: ({ row, tabIndex }) => (
        <Button tabIndex={tabIndex} onClick={() => setSelected(row.id)}>
          {row.invoiceNumber}
        </Button>
      ),
    },
    {
      field: "assignmentTitle",
      headerName: "Work assignment",
      minWidth: 180,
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
      field: "amountPaise",
      headerName: "Amount",
      width: 135,
      valueFormatter: (value: number) => budgetText(value),
    },
    {
      field: "paymentStatus",
      headerName: "Payment",
      width: 135,
      sortable: false,
      renderCell: ({ row }) =>
        row.status === "approved" ? (
          <StatusChip value={row.paymentStatus} />
        ) : null,
    },
    {
      field: "submittedAt",
      headerName: "Submitted",
      width: 125,
      valueFormatter: (value: string) => workDate(value),
    },
    {
      field: "status",
      headerName: "Status",
      width: 155,
      renderCell: ({ row }) => <StatusChip value={row.status} />,
    },
  ];
  return (
    <>
      <OperationsTable
        label="Contractor invoices"
        path="/invoices"
        columns={columns}
        searchLabel="Invoice number"
        statusOptions={invoiceStatuses}
        initialSort="submittedAt"
        params={{
          contractorId: contractor?.id,
          projectId: projectId ?? project?.id,
          assignmentId: assignment?.id,
          ...dateParams(dates),
        }}
        extraFilters={
          <>
            {!projectId && user?.role !== "contractor" && (
              <ProjectPicker value={project} onChange={setProject} />
            )}
            <OperationsPicker
              path="/contractor-assignments"
              label="Assignment"
              params={{ contractorId: contractor?.id, projectId }}
              value={assignment}
              onChange={setAssignment}
            />
            <DateFilters value={dates} onChange={setDates} />
          </>
        }
      />
      {id && (
        <Dialog
          open
          maxWidth="md"
          fullWidth
          aria-labelledby="invoice-title"
          onClose={() => setSelected(null)}
        >
          <DialogTitle id="invoice-title">
            {selected ? "Invoice " + selected.invoiceNumber : "Invoice details"}
          </DialogTitle>
          <DialogContent dividers>
            {detail.isPending && <LinearProgress />}
            {detail.error && (
              <Alert severity="error">{apiError(detail.error)}</Alert>
            )}
            {selected && (
              <Stack spacing={1.5}>
                <StatusChip value={selected.status} />
                <Typography variant="body2">
                  {selected.assignmentTitle} · {selected.projectName}
                </Typography>
                <Typography variant="body2">
                  Amount {budgetText(selected.amountPaise)}
                </Typography>
                {selected.status === "approved" && (
                  <Stack spacing={1}>
                    <Typography variant="subtitle2">Payment status</Typography>
                    <div>
                      <StatusChip value={selected.paymentStatus} />
                    </div>
                    <Typography variant="body2">
                      Paid {budgetText(selected.paidAmountPaise)}
                    </Typography>
                    <Typography variant="body2">
                      Outstanding {budgetText(selected.outstandingAmountPaise)}
                    </Typography>
                    {canRecordPayment &&
                      selected.outstandingAmountPaise > 0 && (
                        <Button
                          variant="contained"
                          sx={{ alignSelf: "flex-start" }}
                          onClick={() => setRecordingPayment(true)}
                        >
                          Record payment
                        </Button>
                      )}
                    <Typography variant="subtitle2">Payment history</Typography>
                    <PaymentTable invoiceId={selected.id} />
                  </Stack>
                )}
                <Typography variant="body2">
                  Submitted {workDate(selected.submittedAt)}
                </Typography>
                {selected.description && (
                  <Typography variant="body2" sx={{ whiteSpace: "pre-wrap" }}>
                    {selected.description}
                  </Typography>
                )}
                {selected.reviewerComment && (
                  <Alert
                    severity={
                      selected.status === "rejected" ? "warning" : "info"
                    }
                  >
                    {selected.reviewerComment}
                  </Alert>
                )}
                <DocumentsWorkspace
                  projectId={selected.projectId}
                  attachment={{
                    resourceType: "invoice",
                    resourceId: selected.id,
                  }}
                  canUpload={selected.status !== "approved"}
                />
              </Stack>
            )}
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setSelected(null)}>Close</Button>
          </DialogActions>
        </Dialog>
      )}
      {recordingPayment && selected && (
        <RecordPaymentDialog
          invoice={selected}
          onClose={() => setRecordingPayment(false)}
        />
      )}
    </>
  );
}

function ContractorWorkspace({ id, own }: { id: string; own: boolean }) {
  const { user } = useAuth();
  const [tab, setTab] = useState("overview");
  const [edit, setEdit] = useState(false);
  const [changeStatus, setChangeStatus] = useState(false);
  const detail = useQuery({
    queryKey: ["operations", "contractor", id],
    queryFn: ({ signal }) => getData<Contractor>(`/contractors/${id}`, signal),
  });
  if (detail.isPending)
    return <LinearProgress aria-label="Loading contractor" />;
  if (detail.error || !detail.data)
    return <Alert severity="error">{apiError(detail.error)}</Alert>;
  const record = detail.data;
  const admin = user?.role === "organization_admin";
  const showInvoices = user?.role !== "site_engineer";
  return (
    <>
      {!own && (
        <Button component={Link} to="/contractors">
          Back to contractors
        </Button>
      )}
      <PageHeader
        title={record.companyName}
        description={record.specialization}
        action={
          admin && (
            <Stack direction="row" spacing={1}>
              <Button variant="outlined" onClick={() => setEdit(true)}>
                Edit contractor
              </Button>
              <Button onClick={() => setChangeStatus(true)}>
                {record.isActive ? "Deactivate" : "Activate"}
              </Button>
            </Stack>
          )
        }
      />
      <Tabs
        aria-label="Contractor workspace"
        value={tab}
        onChange={(_event, value: string) => setTab(value)}
        sx={{ mb: 2 }}
        variant="scrollable"
      >
        <Tab label="Overview" value="overview" />
        <Tab label="Assignments" value="assignments" />
        <Tab label="Progress" value="progress" />
        {showInvoices && <Tab label="Invoices" value="invoices" />}
      </Tabs>
      {tab === "overview" && (
        <Paper variant="outlined" sx={{ p: 2 }}>
          <Stack spacing={1}>
            <StatusChip value={record.isActive ? "active" : "inactive"} />
            {record.contactPerson && (
              <Typography variant="body2">
                Contact {record.contactPerson} · {record.email}
              </Typography>
            )}
            {record.phone && (
              <Typography variant="body2">Phone {record.phone}</Typography>
            )}
            {record.address && (
              <Typography variant="body2">Address {record.address}</Typography>
            )}
            {record.description && (
              <Typography variant="body2" sx={{ whiteSpace: "pre-wrap" }}>
                {record.description}
              </Typography>
            )}
            <Typography variant="body2">
              Project teams{" "}
              {record.projects.map((project) => project.name).join(", ") || "—"}
            </Typography>
            {own && !record.isActive && (
              <Alert severity="warning">
                This profile is inactive. Existing work and invoice history are
                still available.
              </Alert>
            )}
          </Stack>
        </Paper>
      )}
      {tab === "assignments" && (
        <ContractorAssignmentsPanel contractor={record} />
      )}
      {tab === "progress" && (
        <ContractorAssignmentsPanel contractor={record} progressOnly />
      )}
      {tab === "invoices" && showInvoices && (
        <ContractorInvoicesPanel contractor={record} />
      )}
      {edit && (
        <ContractorEditor record={record} onClose={() => setEdit(false)} />
      )}
      {changeStatus && (
        <ContractorStatusDialog
          record={record}
          onClose={() => setChangeStatus(false)}
        />
      )}
    </>
  );
}

export function ContractorDetailsPage() {
  const { contractorId = "" } = useParams();
  const { user } = useAuth();
  return (
    <ContractorWorkspace id={contractorId} own={user?.role === "contractor"} />
  );
}

export function ContractorsPage() {
  const { user } = useAuth();
  const own = user?.role === "contractor";
  const admin = user?.role === "organization_admin";
  const global = user?.role === "super_admin";
  const [specialization, setSpecialization] = useState("");
  const [project, setProject] = useState<ProjectOption | null>(null);
  const [organization, setOrganization] = useState<OrganizationOption | null>(
    null,
  );
  const [editor, setEditor] = useState<Contractor | "new" | null>(null);
  const [changeStatus, setChangeStatus] = useState<Contractor | null>(null);
  const profile = useQuery({
    queryKey: ["operations", "my-contractor"],
    enabled: own,
    queryFn: ({ signal }) =>
      workList<Contractor>("/contractors", { limit: 1 }, signal),
  });
  if (own) {
    if (profile.isPending)
      return <LinearProgress aria-label="Loading contractor profile" />;
    if (profile.error)
      return <Alert severity="error">{apiError(profile.error)}</Alert>;
    const id = profile.data?.data[0]?.id;
    return id ? (
      <ContractorWorkspace id={id} own />
    ) : (
      <Alert severity="info">
        Your organization has not linked a contractor profile to this account.
      </Alert>
    );
  }
  const columns: GridColDef<Contractor>[] = [
    {
      field: "companyName",
      headerName: "Company",
      minWidth: 210,
      flex: 1,
      renderCell: ({ row, tabIndex }) => (
        <Button
          component={Link}
          to={`/contractors/${row.id}`}
          tabIndex={tabIndex}
        >
          {row.companyName}
        </Button>
      ),
    },
    {
      field: "specialization",
      headerName: "Specialization",
      minWidth: 160,
      flex: 1,
    },
    ...(user?.role === "site_engineer"
      ? []
      : [{ field: "contactPerson", headerName: "Contact", width: 155 }]),
    {
      field: "projects",
      headerName: "Project teams",
      minWidth: 190,
      flex: 1,
      sortable: false,
      valueFormatter: (items: Contractor["projects"]) =>
        items?.map((item) => item.name).join(", ") || "—",
    },
    {
      field: "isActive",
      headerName: "Status",
      width: 110,
      sortable: false,
      renderCell: ({ row }) => (
        <StatusChip value={row.isActive ? "active" : "inactive"} />
      ),
    },
  ];
  if (admin)
    columns.push({
      field: "actions",
      headerName: "Actions",
      width: 180,
      sortable: false,
      renderCell: ({ row, tabIndex }) => (
        <OpsRowActions>
          <Button
            tabIndex={tabIndex}
            aria-label={`Edit ${row.companyName}`}
            onClick={() => setEditor(row)}
          >
            Edit
          </Button>
          <Button
            tabIndex={tabIndex}
            aria-label={`${row.isActive ? "Deactivate" : "Activate"} ${row.companyName}`}
            onClick={() => setChangeStatus(row)}
          >
            {row.isActive ? "Deactivate" : "Activate"}
          </Button>
        </OpsRowActions>
      ),
    });
  return (
    <>
      <PageHeader
        title="Contractors"
        description="Contractor profiles, assignments, progress and invoices."
        action={
          admin && (
            <Button variant="contained" onClick={() => setEditor("new")}>
              Add contractor
            </Button>
          )
        }
      />
      <OperationsTable
        label="Contractors"
        path="/contractors"
        initialSort="companyName"
        initialOrder="asc"
        columns={columns}
        searchLabel="Company or contact name"
        statusOptions={["active", "inactive"]}
        params={{
          projectId: project?.id,
          organizationId: organization?._id,
          specialization: specialization.trim() || undefined,
        }}
        extraFilters={
          <>
            <TextField
              label="Specialization"
              value={specialization}
              onChange={(event) =>
                setSpecialization(event.target.value.slice(0, 120))
              }
            />
            <ProjectPicker value={project} onChange={setProject} />
            {global && (
              <OrganizationPicker
                value={organization}
                onChange={setOrganization}
              />
            )}
          </>
        }
      />
      {editor && (
        <ContractorEditor
          record={editor === "new" ? undefined : editor}
          onClose={() => setEditor(null)}
        />
      )}
      {changeStatus && (
        <ContractorStatusDialog
          record={changeStatus}
          onClose={() => setChangeStatus(null)}
        />
      )}
    </>
  );
}

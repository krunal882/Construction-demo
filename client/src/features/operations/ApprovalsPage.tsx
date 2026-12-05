import { useSearchParams } from "react-router";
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
import { useState, type FormEvent } from "react";
import { apiError, getData } from "../../api/client";
import { saveWork } from "../../api/project-work";
import { PageHeader } from "../../components/Controls";
import {
  OrganizationPicker,
  type OrganizationOption,
} from "../../components/OrganizationPicker";
import { useAuth } from "../../context/AuthContext";
import {
  approvalStatuses,
  approvalTypes,
  type Approval,
  type PickerRecord,
} from "../../types/operations";
import { budgetText, workDate, workLabel } from "../../types/work";
import { ProjectPicker, type ProjectOption } from "../projects/ProjectPicker";
import {
  allDates,
  dateParams,
  DateFilters,
  OperationsPicker,
  OperationsTable,
  SelectFilter,
  StatusChip,
} from "./OperationsTable";

const approvalLabels: Record<Approval["type"], string> = {
  material_request: "Material request",
  contractor_invoice: "Contractor invoice",
  milestone: "Milestone",
};

const resourceFields = {
  material_request: [
    ["materialName", "Material"],
    ["sku", "SKU"],
    ["quantity", "Requested quantity"],
    ["unit", "Base unit"],
    ["remainingQuantity", "Remaining reservation"],
    ["consumedQuantity", "Consumed"],
    ["releasedQuantity", "Released"],
    ["requiredDate", "Required date"],
    ["purpose", "Purpose"],
  ],
  contractor_invoice: [
    ["companyName", "Contractor"],
    ["assignmentTitle", "Work assignment"],
    ["invoiceNumber", "Invoice number"],
    ["amountPaise", "Invoice amount"],
    ["agreedAmountPaise", "Agreed cost"],
    ["committedPaise", "Current commitments"],
    ["description", "Description"],
  ],
  milestone: [
    ["title", "Milestone"],
    ["phaseName", "Phase"],
    ["dueDate", "Due date"],
    ["submittedAt", "Submitted"],
    ["description", "Description"],
  ],
} as const;

function detailValue(field: string, value: string | number) {
  if (typeof value === "number" && field.endsWith("Paise"))
    return budgetText(value);
  if (
    typeof value === "string" &&
    ["requiredDate", "dueDate", "submittedAt"].includes(field)
  )
    return workDate(value);
  return String(value);
}

export function ApprovalDialog({
  id,
  onClose,
}: {
  id: string;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const [decision, setDecision] = useState<"approve" | "reject" | null>(null);
  const [comment, setComment] = useState("");
  const path = `/approvals/${id}`;
  const details = useQuery({
    queryKey: ["operations", "approval", id],
    queryFn: ({ signal }) => getData<Approval>(path, signal),
  });
  const save = useMutation({
    mutationFn: (choice: "approve" | "reject") =>
      saveWork<Approval>("post", `${path}/${choice}`, {
        comment: comment.trim(),
      }),
    onSuccess: async () => {
      setDecision(null);
      setComment("");
      await Promise.all([
        client.invalidateQueries({ queryKey: ["operations"] }),
        client.invalidateQueries({ queryKey: ["projects"] }),
      ]);
    },
    onError: () => client.invalidateQueries({ queryKey: ["operations"] }),
  });
  const record = details.data;
  return (
    <Dialog
      open
      maxWidth="sm"
      fullWidth
      aria-labelledby="approval-dialog-title"
      onClose={save.isPending ? undefined : onClose}
    >
      <DialogTitle id="approval-dialog-title">
        {record
          ? `${approvalLabels[record.type]} approval`
          : "Approval details"}
      </DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2}>
          {details.isPending && (
            <LinearProgress aria-label="Loading approval" />
          )}
          {details.error && (
            <Alert severity="error">{apiError(details.error)}</Alert>
          )}
          {save.error && <Alert severity="error">{apiError(save.error)}</Alert>}
          {record && (
            <>
              <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
                <StatusChip value={record.status} />
                <Typography variant="subtitle1">
                  {record.projectName}
                </Typography>
              </Stack>
              <Typography variant="body2">
                Requested by {record.requesterName ?? "Former user"} ·{" "}
                {new Date(record.requestedAt).toLocaleString()}
              </Typography>
              {record.resource && (
                <dl className="grid gap-3 sm:grid-cols-2">
                  {resourceFields[record.type].map(([field, label]) => {
                    const value = record.resource?.[field];
                    return value == null || value === "" ? null : (
                      <div key={field}>
                        <Typography
                          component="dt"
                          variant="caption"
                          color="text.secondary"
                        >
                          {label}
                        </Typography>
                        <Typography
                          component="dd"
                          variant="body2"
                          sx={{
                            whiteSpace: "pre-wrap",
                            overflowWrap: "anywhere",
                          }}
                        >
                          {detailValue(field, value)}
                        </Typography>
                      </div>
                    );
                  })}
                </dl>
              )}
              <Typography variant="subtitle2">Approval history</Typography>
              {record.history.map((entry, index) => (
                <Paper
                  key={`${entry.timestamp}-${index}`}
                  variant="outlined"
                  sx={{ p: 1.25 }}
                >
                  <Typography variant="body2">
                    {workLabel(entry.action)} ·{" "}
                    {entry.actorName ?? "Former user"}
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    {new Date(entry.timestamp).toLocaleString()}
                  </Typography>
                  {entry.comment && (
                    <Typography variant="body2" sx={{ whiteSpace: "pre-wrap" }}>
                      {entry.comment}
                    </Typography>
                  )}
                </Paper>
              ))}
              {record.canDecide &&
                (decision ? (
                  <Stack
                    component="form"
                    spacing={1.5}
                    onSubmit={(event: FormEvent<HTMLFormElement>) => {
                      event.preventDefault();
                      if (decision !== "reject" || comment.trim())
                        save.mutate(decision);
                    }}
                  >
                    <TextField
                      label="Reviewer comment"
                      value={comment}
                      onChange={(event) => setComment(event.target.value)}
                      multiline
                      minRows={2}
                      required={decision === "reject"}
                      slotProps={{ htmlInput: { maxLength: 2000 } }}
                    />
                    <Stack
                      direction="row"
                      spacing={1}
                      sx={{ justifyContent: "flex-end" }}
                    >
                      <Button
                        disabled={save.isPending}
                        onClick={() => setDecision(null)}
                      >
                        Back
                      </Button>
                      <Button
                        type="submit"
                        variant="contained"
                        color={decision === "reject" ? "error" : "primary"}
                        loading={save.isPending}
                        disabled={decision === "reject" && !comment.trim()}
                      >
                        Confirm{" "}
                        {decision === "reject" ? "rejection" : "approval"}
                      </Button>
                    </Stack>
                  </Stack>
                ) : (
                  <Stack
                    direction="row"
                    spacing={1}
                    sx={{ justifyContent: "flex-end" }}
                  >
                    <Button
                      color="error"
                      variant="outlined"
                      onClick={() => {
                        save.reset();
                        setDecision("reject");
                      }}
                    >
                      Reject
                    </Button>
                    <Button
                      variant="contained"
                      onClick={() => {
                        save.reset();
                        setDecision("approve");
                      }}
                    >
                      Approve
                    </Button>
                  </Stack>
                ))}
            </>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={save.isPending}>
          Close
        </Button>
      </DialogActions>
    </Dialog>
  );
}

export function ApprovalsPage() {
  const { user } = useAuth();
  const [tab, setTab] = useState("pending");
  const [type, setType] = useState("");
  const [organization, setOrganization] = useState<OrganizationOption | null>(
    null,
  );
  const [project, setProject] = useState<ProjectOption | null>(null);
  const [requester, setRequester] = useState<PickerRecord | null>(null);
  const [dates, setDates] = useState(allDates);
  const [search, setSearch] = useSearchParams();
  const selected = search.get("approvalId");
  const setSelected = (id: string | null) =>
    setSearch(id ? { approvalId: id } : {}, { replace: true });
  const ownOnly = user?.role === "site_engineer";
  const global = user?.role === "super_admin";
  const columns: GridColDef<Approval>[] = [
    {
      field: "type",
      headerName: "Type",
      width: 155,
      valueFormatter: (value: Approval["type"]) => approvalLabels[value],
    },
    {
      field: "resourceTitle",
      headerName: "Resource",
      flex: 1,
      minWidth: 170,
      sortable: false,
    },
    {
      field: "projectName",
      headerName: "Project",
      flex: 1,
      minWidth: 155,
      sortable: false,
    },
    {
      field: "requesterName",
      headerName: "Requested by",
      width: 135,
      sortable: false,
    },
    {
      field: "requestedAt",
      headerName: "Requested",
      width: 120,
      valueFormatter: (value: string) => workDate(value),
    },
    {
      field: "status",
      headerName: "Status",
      width: 110,
      renderCell: ({ row }) => <StatusChip value={row.status} />,
    },
    {
      field: "reviewerName",
      headerName: "Reviewer",
      width: 130,
      sortable: false,
    },
    {
      field: "reviewedAt",
      headerName: "Decided",
      width: 120,
      valueFormatter: (value?: string) => (value ? workDate(value) : "—"),
    },
    {
      field: "actions",
      headerName: "Actions",
      width: 110,
      sortable: false,
      renderCell: ({ row, tabIndex }) => (
        <Button
          tabIndex={tabIndex}
          aria-label={`Review ${row.resourceTitle ?? row.type}`}
          onClick={() => setSelected(row.id)}
        >
          {row.canDecide ? "Review" : "Details"}
        </Button>
      ),
    },
  ];
  return (
    <>
      <PageHeader
        title="Approvals"
        description="Review material requests, contractor invoices and milestones."
      />
      <Tabs
        aria-label="Approval views"
        value={tab}
        onChange={(_event, value: string) => setTab(value)}
        sx={{ mb: 2 }}
      >
        <Tab label="Pending approvals" value="pending" />
        <Tab label="Approval history" value="history" />
        {!ownOnly && <Tab label="My submissions" value="mine" />}
      </Tabs>
      <OperationsTable
        key={tab}
        label="Approvals"
        path="/approvals"
        columns={columns}
        initialSort="requestedAt"
        searchLabel="Reviewer comment"
        statusOptions={
          tab !== "pending"
            ? approvalStatuses.filter(
                (status) => tab !== "history" || status !== "pending",
              )
            : undefined
        }
        params={{
          type: type || undefined,
          organizationId: organization?._id,
          projectId: project?.id,
          ...dateParams(dates),
          ...(tab === "pending" && { status: "pending" }),
          ...(tab === "history" && { history: "true" }),
          requestedBy: tab === "mine" || ownOnly ? user?.id : requester?.id,
        }}
        extraFilters={
          <>
            <SelectFilter
              label="Approval type"
              value={type}
              onChange={setType}
              options={
                ownOnly
                  ? approvalTypes.filter(
                      (type) => type !== "contractor_invoice",
                    )
                  : approvalTypes
              }
            />
            <ProjectPicker value={project} onChange={setProject} />
            {global && (
              <OrganizationPicker
                value={organization}
                onChange={setOrganization}
              />
            )}
            {(global || user?.role === "organization_admin") &&
              tab !== "mine" && (
                <OperationsPicker
                  path="/users"
                  label="Requester"
                  value={requester}
                  onChange={setRequester}
                />
              )}
            <DateFilters value={dates} onChange={setDates} />
          </>
        }
      />
      {selected && (
        <ApprovalDialog id={selected} onClose={() => setSelected(null)} />
      )}
    </>
  );
}

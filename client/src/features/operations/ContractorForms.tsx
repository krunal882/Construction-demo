import {
  Alert,
  Button,
  Dialog,
  DialogContent,
  DialogTitle,
  LinearProgress,
  Paper,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Controller, useForm } from "react-hook-form";
import { z } from "zod";
import { apiError, getData } from "../../api/client";
import { saveWork, workList } from "../../api/project-work";
import { useAuth } from "../../context/AuthContext";
import {
  assignmentStatuses,
  type Assignment,
  type Contractor,
  type PickerRecord,
  type Progress,
} from "../../types/operations";
import { budgetText, dateInput, workLabel, type Phase } from "../../types/work";
import { ProjectPicker, type ProjectOption } from "../projects/ProjectPicker";
import { OperationDialog } from "./OperationDialog";
import { OperationsPicker, StatusChip } from "./OperationsTable";

const profileSchema = z.object({
  companyName: z.string().trim().min(1).max(120),
  contactPerson: z.string().trim().min(1).max(120),
  email: z.email(),
  phone: z.string().trim().max(40),
  address: z.string().trim().max(300),
  specialization: z.string().trim().min(1).max(120),
  description: z.string().trim().max(2000),
});
const profileFields = [
  ["companyName", "Company name"],
  ["contactPerson", "Contact person"],
  ["email", "Email"],
  ["phone", "Phone"],
  ["address", "Address"],
  ["specialization", "Specialization"],
  ["description", "Description"],
] as const;

export function ContractorEditor({
  record,
  onClose,
}: {
  record?: Contractor;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const [account, setAccount] = useState<PickerRecord | null>(null);
  const [formError, setFormError] = useState("");
  const { control, handleSubmit, setValue } = useForm<
    z.infer<typeof profileSchema>
  >({
    resolver: zodResolver(profileSchema),
    defaultValues: {
      companyName: record?.companyName ?? "",
      contactPerson: record?.contactPerson ?? "",
      email: record?.email ?? "",
      phone: record?.phone ?? "",
      address: record?.address ?? "",
      specialization: record?.specialization ?? "",
      description: record?.description ?? "",
    },
  });
  const save = useMutation({
    mutationFn: (input: object) =>
      saveWork<Contractor>(
        record ? "patch" : "post",
        record ? `/contractors/${record.id}` : "/contractors",
        input,
      ),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ["operations"] });
      onClose();
    },
  });
  return (
    <Dialog
      open
      fullWidth
      maxWidth="sm"
      aria-labelledby="contractor-editor-title"
      onClose={save.isPending ? undefined : onClose}
    >
      <DialogTitle id="contractor-editor-title">
        {record ? "Edit contractor" : "Add contractor"}
      </DialogTitle>
      <DialogContent dividers>
        <Stack
          component="form"
          noValidate
          spacing={2}
          onSubmit={handleSubmit((input) => {
            if (!record && !account) {
              setFormError("Select a contractor account");
              return;
            }
            setFormError("");
            save.mutate(record ? input : { ...input, userId: account?.id });
          })}
        >
          {!record && (
            <OperationsPicker
              path="/contractors/account-options"
              label="Contractor account"
              required
              value={account}
              onChange={(item) => {
                setAccount(item);
                if (item?.name) setValue("contactPerson", item.name);
                if (item?.email) setValue("email", item.email);
              }}
            />
          )}
          {profileFields.map(([name, label]) => (
            <Controller
              key={name}
              name={name}
              control={control}
              render={({ field: { ref, ...field }, fieldState }) => (
                <TextField
                  {...field}
                  inputRef={ref}
                  label={label}
                  multiline={name === "description"}
                  disabled={save.isPending}
                  required={[
                    "companyName",
                    "contactPerson",
                    "email",
                    "specialization",
                  ].includes(name)}
                  error={Boolean(fieldState.error)}
                  helperText={fieldState.error?.message}
                />
              )}
            />
          ))}
          {(save.error || formError) && (
            <Alert severity="error">
              {save.error ? apiError(save.error) : formError}
            </Alert>
          )}
          <Stack
            direction="row"
            spacing={1}
            sx={{ justifyContent: "flex-end" }}
          >
            <Button disabled={save.isPending} onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="contained" loading={save.isPending}>
              Save contractor
            </Button>
          </Stack>
        </Stack>
      </DialogContent>
    </Dialog>
  );
}

const assignmentForm = z
  .object({
    title: z.string().trim().min(1).max(120),
    description: z.string().trim().max(2000),
    agreedAmountPaise: z
      .string()
      .trim()
      .regex(/^\d+$/, "Enter a non-negative whole number")
      .transform(Number)
      .pipe(z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)),
    startDate: z.iso.date(),
    expectedCompletionDate: z.iso.date(),
    phaseId: z.string(),
    status: z.enum(assignmentStatuses),
  })
  .refine((value) => value.expectedCompletionDate >= value.startDate, {
    path: ["expectedCompletionDate"],
    message: "Expected completion must be on or after the start date",
  });
const assignmentFields = [
  ["title", "Assignment title"],
  ["description", "Description"],
  ["agreedAmountPaise", "Agreed cost (paise)"],
  ["startDate", "Start date"],
  ["expectedCompletionDate", "Expected completion"],
] as const;

export function AssignmentEditor({
  record,
  project,
  contractor,
  onClose,
}: {
  record?: Assignment;
  project?: ProjectOption;
  contractor?: PickerRecord;
  onClose: () => void;
}) {
  const { user } = useAuth();
  const client = useQueryClient();
  const [selectedProject, setProject] = useState<ProjectOption | null>(
    project ?? null,
  );
  const [selectedContractor, setContractor] = useState<PickerRecord | null>(
    contractor ?? null,
  );
  const [formError, setFormError] = useState("");
  const projectId = record?.projectId ?? selectedProject?.id;
  const phases = useQuery({
    queryKey: ["projects", projectId, "phases"],
    enabled: Boolean(projectId),
    queryFn: ({ signal }) =>
      getData<Phase[]>(`/projects/${projectId}/phases`, signal),
  });
  const { control, handleSubmit, setValue } = useForm<
    z.input<typeof assignmentForm>,
    unknown,
    z.output<typeof assignmentForm>
  >({
    resolver: zodResolver(assignmentForm),
    defaultValues: {
      title: record?.title ?? "",
      description: record?.description ?? "",
      agreedAmountPaise: String(record?.agreedAmountPaise ?? 0),
      startDate: dateInput(record?.startDate),
      expectedCompletionDate: dateInput(record?.expectedCompletionDate),
      phaseId: record?.phaseId ?? "",
      status: record?.status ?? "assigned",
    },
  });
  const save = useMutation({
    mutationFn: (input: object) =>
      saveWork<Assignment>(
        record ? "patch" : "post",
        record
          ? `/contractor-assignments/${record.id}`
          : "/contractor-assignments",
        input,
      ),
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ["operations"] }),
        client.invalidateQueries({ queryKey: ["projects"] }),
      ]);
      onClose();
    },
  });
  return (
    <Dialog
      open
      fullWidth
      maxWidth="sm"
      aria-labelledby="assignment-editor-title"
      onClose={save.isPending ? undefined : onClose}
    >
      <DialogTitle id="assignment-editor-title">
        {record ? "Edit work assignment" : "Add work assignment"}
      </DialogTitle>
      <DialogContent dividers>
        <Stack
          component="form"
          noValidate
          spacing={2}
          onSubmit={handleSubmit(({ phaseId, status, ...input }) => {
            const details = { ...input, phaseId: phaseId || null };
            if (record) {
              save.mutate({ ...details, status });
              return;
            }
            if (!projectId || !selectedContractor) {
              setFormError("Select a project and contractor");
              return;
            }
            setFormError("");
            save.mutate({
              ...details,
              projectId,
              contractorId: selectedContractor.id,
            });
          })}
        >
          {record || project ? (
            <TextField
              label="Project"
              value={record?.projectName ?? project?.name ?? ""}
              slotProps={{ input: { readOnly: true } }}
            />
          ) : (
            <ProjectPicker
              value={selectedProject}
              onChange={(value) => {
                setProject(value);
                setValue("phaseId", "");
                if (!contractor) setContractor(null);
              }}
              required
            />
          )}
          {record || contractor ? (
            <TextField
              label="Contractor"
              value={record?.companyName ?? contractor?.companyName ?? ""}
              slotProps={{ input: { readOnly: true } }}
            />
          ) : (
            <OperationsPicker
              path="/contractors"
              label="Contractor"
              required
              value={selectedContractor}
              onChange={setContractor}
              params={{
                status: "active",
                ...(user?.role === "project_manager" && { projectId }),
              }}
            />
          )}
          {assignmentFields.map(([name, label]) => {
            const type =
              name === "startDate" || name === "expectedCompletionDate"
                ? "date"
                : "text";
            return (
              <Controller
                key={name}
                name={name}
                control={control}
                render={({ field: { ref, ...field }, fieldState }) => (
                  <TextField
                    {...field}
                    inputRef={ref}
                    label={label}
                    type={type}
                    required={name !== "description"}
                    multiline={name === "description"}
                    disabled={save.isPending}
                    slotProps={{
                      inputLabel: {
                        shrink: type === "date" ? true : undefined,
                      },
                    }}
                    error={Boolean(fieldState.error)}
                    helperText={fieldState.error?.message}
                  />
                )}
              />
            );
          })}
          <Controller
            name="phaseId"
            control={control}
            render={({ field: { ref, ...field } }) => (
              <TextField
                {...field}
                inputRef={ref}
                label="Phase"
                select
                disabled={!projectId || phases.isPending}
                slotProps={{
                  select: { native: true },
                  inputLabel: { shrink: true },
                }}
              >
                <option value="">No phase</option>
                {phases.data?.map((phase) => (
                  <option key={phase._id} value={phase._id}>
                    {phase.name}
                  </option>
                ))}
              </TextField>
            )}
          />
          {record && (
            <Controller
              name="status"
              control={control}
              render={({ field: { ref, ...field } }) => (
                <TextField
                  {...field}
                  inputRef={ref}
                  label="Status"
                  select
                  slotProps={{
                    select: { native: true },
                    inputLabel: { shrink: true },
                  }}
                >
                  {assignmentStatuses.map((status) => (
                    <option value={status} key={status}>
                      {workLabel(status)}
                    </option>
                  ))}
                </TextField>
              )}
            />
          )}
          {(save.error || formError) && (
            <Alert severity="error">
              {save.error ? apiError(save.error) : formError}
            </Alert>
          )}
          <Stack
            direction="row"
            spacing={1}
            sx={{ justifyContent: "flex-end" }}
          >
            <Button disabled={save.isPending} onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="contained" loading={save.isPending}>
              Save assignment
            </Button>
          </Stack>
        </Stack>
      </DialogContent>
    </Dialog>
  );
}

export function ProgressDialog({
  assignment,
  onClose,
}: {
  assignment: Assignment;
  onClose: () => void;
}) {
  const { user } = useAuth();
  const client = useQueryClient();
  const [page, setPage] = useState(1);
  const [notes, setNotes] = useState("");
  const [progress, setProgress] = useState(assignment.progress);
  const path = `/contractor-assignments/${assignment.id}/progress`;
  const history = useQuery({
    queryKey: ["operations", path, page],
    queryFn: ({ signal }) =>
      workList<Progress>(path, { page, limit: 10 }, signal),
  });
  const save = useMutation({
    mutationFn: () =>
      saveWork<Progress>("post", path, { progress, description: notes.trim() }),
    onSuccess: async () => {
      setNotes("");
      setPage(1);
      await client.invalidateQueries({ queryKey: ["operations"] });
    },
  });
  const canSubmit =
    user?.role === "contractor" &&
    assignment.contractorActive &&
    assignment.status !== "cancelled";
  return (
    <Dialog
      open
      fullWidth
      maxWidth="sm"
      aria-labelledby="progress-dialog-title"
      onClose={save.isPending ? undefined : onClose}
    >
      <DialogTitle id="progress-dialog-title">
        Progress · {assignment.title}
      </DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2}>
          <StatusChip value={assignment.status} />
          <LinearProgress
            variant="determinate"
            value={history.data?.data[0]?.progress ?? assignment.progress}
            aria-label="Assignment progress"
          />
          {canSubmit && (
            <Stack
              component="form"
              spacing={1.5}
              onSubmit={(event: FormEvent<HTMLFormElement>) => {
                event.preventDefault();
                if (notes.trim()) save.mutate();
              }}
            >
              <TextField
                label="Progress (%)"
                required
                type="number"
                value={progress}
                onChange={(event) => setProgress(Number(event.target.value))}
                slotProps={{
                  htmlInput: {
                    min: history.data?.data[0]?.progress ?? assignment.progress,
                    max: 100,
                    step: 1,
                  },
                }}
              />
              <TextField
                label="Progress notes"
                required
                multiline
                minRows={2}
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                slotProps={{ htmlInput: { maxLength: 2000 } }}
              />
              <Button
                variant="contained"
                loading={save.isPending}
                type="submit"
                sx={{ alignSelf: "flex-start" }}
              >
                Submit progress
              </Button>
            </Stack>
          )}
          {(save.error || history.error) && (
            <Alert severity="error">
              {apiError(save.error ?? history.error)}
            </Alert>
          )}
          {history.isPending && (
            <LinearProgress aria-label="Loading progress history" />
          )}
          {history.data?.pagination.total === 0 && (
            <Typography variant="body2">
              No progress submissions yet.
            </Typography>
          )}
          {history.data?.data.map((entry) => (
            <Paper key={entry.id} variant="outlined" sx={{ p: 1.5 }}>
              <Typography variant="subtitle2">
                {entry.progress}% ·{" "}
                {new Date(entry.submittedAt).toLocaleString()}
              </Typography>
              <Typography variant="body2" sx={{ whiteSpace: "pre-wrap" }}>
                {entry.description}
              </Typography>
            </Paper>
          ))}
          <Stack
            direction="row"
            spacing={1}
            sx={{ justifyContent: "flex-end" }}
          >
            {history.data && history.data.pagination.totalPages > 1 && (
              <>
                <Button disabled={page <= 1} onClick={() => setPage(page - 1)}>
                  Previous
                </Button>
                <Button
                  disabled={page >= history.data.pagination.totalPages}
                  onClick={() => setPage(page + 1)}
                >
                  Next
                </Button>
              </>
            )}
            <Button onClick={onClose}>Close</Button>
          </Stack>
        </Stack>
      </DialogContent>
    </Dialog>
  );
}

export function InvoiceEditor({
  assignment,
  onClose,
}: {
  assignment: Assignment;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const save = useMutation({
    mutationFn: (input: object) =>
      saveWork("post", "/invoices", { ...input, assignmentId: assignment.id }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ["operations"] });
      onClose();
    },
  });
  return (
    <OperationDialog
      title={`Submit invoice · ${assignment.title}`}
      action="Submit invoice"
      pending={save.isPending}
      error={save.error ? apiError(save.error) : undefined}
      onClose={onClose}
      onSubmit={(values) =>
        save.mutate({
          invoiceNumber: String(values.get("invoiceNumber")),
          amountPaise: Number(values.get("amountPaise")),
          description: String(values.get("description")),
        })
      }
    >
      {assignment.agreedAmountPaise !== undefined && (
        <Typography variant="body2">
          Agreed cost {budgetText(assignment.agreedAmountPaise)}
        </Typography>
      )}
      <TextField
        name="invoiceNumber"
        label="Invoice number"
        required
        slotProps={{ htmlInput: { maxLength: 64 } }}
      />
      <TextField
        name="amountPaise"
        label="Invoice amount (paise)"
        required
        type="number"
        slotProps={{ htmlInput: { min: 1, step: 1 } }}
      />
      <TextField
        name="description"
        label="Description"
        multiline
        minRows={2}
        slotProps={{ htmlInput: { maxLength: 2000 } }}
      />
    </OperationDialog>
  );
}

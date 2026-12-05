import {
  Alert,
  Button,
  Chip,
  Dialog,
  DialogContent,
  DialogTitle,
  LinearProgress,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
} from "@mui/material";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { api, apiError, getData } from "../../api/client";
import { saveWork } from "../../api/project-work";
import { ConfirmDelete } from "../../components/ConfirmDelete";
import {
  dateInput,
  workDate,
  workLabel,
  type Milestone,
  type Phase,
} from "../../types/work";

export function PhasesTab({
  projectId,
  manage,
}: {
  projectId: string;
  manage: boolean;
}) {
  const queryClient = useQueryClient();
  const [editor, setEditor] = useState<Phase | "new" | null>(null);
  const [deleting, setDeleting] = useState<Phase | null>(null);
  const key = ["projects", projectId, "phases"];
  const phases = useQuery({
    queryKey: key,
    queryFn: ({ signal }) =>
      getData<Phase[]>(`/projects/${projectId}/phases`, signal),
  });
  const phase = editor && editor !== "new" ? editor : undefined;
  const save = useMutation({
    mutationFn: (values: FormData) =>
      saveWork<Phase>(
        phase ? "patch" : "post",
        phase ? `/phases/${phase._id}` : `/projects/${projectId}/phases`,
        {
          name: String(values.get("name")),
          description: String(values.get("description")),
          startDate: String(values.get("startDate")),
          endDate: String(values.get("endDate")),
          order: Number(values.get("order")),
        },
      ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: key });
      setEditor(null);
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/phases/${id}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: key }),
    onSettled: () => setDeleting(null),
  });

  return (
    <Stack spacing={2}>
      {manage && (
        <Button
          variant="contained"
          sx={{ alignSelf: "flex-start" }}
          onClick={() => {
            save.reset();
            setEditor("new");
          }}
        >
          Add phase
        </Button>
      )}
      {phases.isPending && <LinearProgress aria-label="Loading phases" />}
      {phases.error && (
        <Alert
          severity="error"
          action={<Button onClick={() => void phases.refetch()}>Retry</Button>}
        >
          {apiError(phases.error)}
        </Alert>
      )}
      {remove.error && (
        <Alert severity="error" onClose={() => remove.reset()}>
          {apiError(remove.error)}
        </Alert>
      )}
      {phases.data &&
        (phases.data.length ? (
          <TableContainer component={Paper} variant="outlined">
            <Table size="small" aria-label="Phases">
              <TableHead>
                <TableRow>
                  <TableCell>Order</TableCell>
                  <TableCell>Phase</TableCell>
                  <TableCell>Start date</TableCell>
                  <TableCell>End date</TableCell>
                  {manage && <TableCell align="right">Actions</TableCell>}
                </TableRow>
              </TableHead>
              <TableBody>
                {phases.data.map((item) => (
                  <TableRow key={item._id}>
                    <TableCell>{item.order}</TableCell>
                    <TableCell>{item.name}</TableCell>
                    <TableCell>{workDate(item.startDate)}</TableCell>
                    <TableCell>{workDate(item.endDate)}</TableCell>
                    {manage && (
                      <TableCell align="right">
                        <Button
                          aria-label={`Edit ${item.name}`}
                          onClick={() => {
                            save.reset();
                            setEditor(item);
                          }}
                        >
                          Edit
                        </Button>
                        <Button
                          color="error"
                          aria-label={`Delete ${item.name}`}
                          onClick={() => {
                            remove.reset();
                            setDeleting(item);
                          }}
                        >
                          Delete
                        </Button>
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        ) : (
          <Alert severity="info">No phases have been added.</Alert>
        ))}
      {editor && (
        <Dialog
          open
          fullWidth
          maxWidth="sm"
          onClose={save.isPending ? undefined : () => setEditor(null)}
          aria-labelledby="phase-editor-title"
        >
          <DialogTitle id="phase-editor-title">
            {phase ? "Edit phase" : "Add phase"}
          </DialogTitle>
          <DialogContent dividers>
            <Stack
              component="form"
              spacing={2}
              onSubmit={(event: FormEvent<HTMLFormElement>) => {
                event.preventDefault();
                save.mutate(new FormData(event.currentTarget));
              }}
            >
              <TextField
                name="name"
                label="Phase name"
                defaultValue={phase?.name}
                required
                slotProps={{ htmlInput: { maxLength: 120 } }}
              />
              <TextField
                name="description"
                label="Description"
                defaultValue={phase?.description}
                multiline
                minRows={2}
                slotProps={{ htmlInput: { maxLength: 2000 } }}
              />
              <TextField
                name="startDate"
                label="Start date"
                type="date"
                defaultValue={dateInput(phase?.startDate)}
                required
                slotProps={{ inputLabel: { shrink: true } }}
              />
              <TextField
                name="endDate"
                label="End date"
                type="date"
                defaultValue={dateInput(phase?.endDate)}
                required
                slotProps={{ inputLabel: { shrink: true } }}
              />
              <TextField
                name="order"
                label="Display order"
                type="number"
                defaultValue={
                  phase?.order ?? (phases.data?.at(-1)?.order ?? 0) + 1
                }
                required
                slotProps={{ htmlInput: { min: 0, max: 10000, step: 1 } }}
              />
              {save.error && (
                <Alert severity="error">{apiError(save.error)}</Alert>
              )}
              <Stack
                direction="row"
                spacing={1}
                sx={{ justifyContent: "flex-end" }}
              >
                <Button
                  onClick={() => setEditor(null)}
                  disabled={save.isPending}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="contained"
                  loading={save.isPending}
                >
                  Save phase
                </Button>
              </Stack>
            </Stack>
          </DialogContent>
        </Dialog>
      )}
      {deleting && (
        <ConfirmDelete
          name={deleting.name}
          busy={remove.isPending}
          onCancel={() => setDeleting(null)}
          onConfirm={() => remove.mutate(deleting._id)}
        />
      )}
    </Stack>
  );
}

export function MilestonesTab({
  projectId,
  manage,
  canSubmit,
}: {
  projectId: string;
  manage: boolean;
  canSubmit: boolean;
}) {
  const queryClient = useQueryClient();
  const [editor, setEditor] = useState<Milestone | "new" | null>(null);
  const key = ["projects", projectId, "milestones"];
  const milestones = useQuery({
    queryKey: key,
    queryFn: ({ signal }) =>
      getData<Milestone[]>(`/projects/${projectId}/milestones`, signal),
  });
  const phases = useQuery({
    queryKey: ["projects", projectId, "phases"],
    queryFn: ({ signal }) =>
      getData<Phase[]>(`/projects/${projectId}/phases`, signal),
  });
  const phaseNames = new Map(
    phases.data?.map((phase) => [phase._id, phase.name]),
  );
  const milestone = editor && editor !== "new" ? editor : undefined;
  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ["projects"] });
  };
  const save = useMutation({
    mutationFn: (values: FormData) =>
      saveWork<Milestone>(
        milestone ? "patch" : "post",
        milestone
          ? `/milestones/${milestone._id}`
          : `/projects/${projectId}/milestones`,
        {
          title: String(values.get("title")),
          description: String(values.get("description")),
          phaseId: String(values.get("phaseId")),
          dueDate: String(values.get("dueDate")),
          status: String(values.get("status")),
        },
      ),
    onSuccess: async () => {
      await refresh();
      setEditor(null);
    },
  });
  const submit = useMutation({
    mutationFn: (id: string) =>
      saveWork<Milestone>("post", `/milestones/${id}/submit`, {}),
    onSuccess: refresh,
  });
  const loading = milestones.isPending || phases.isPending;

  return (
    <Stack spacing={2}>
      {manage && (
        <Button
          variant="contained"
          disabled={!phases.data?.length}
          sx={{ alignSelf: "flex-start" }}
          onClick={() => {
            save.reset();
            setEditor("new");
          }}
        >
          Add milestone
        </Button>
      )}
      {manage && phases.data?.length === 0 && (
        <Alert severity="info">Add a phase before creating a milestone.</Alert>
      )}
      {loading && <LinearProgress aria-label="Loading milestones" />}
      {milestones.error && (
        <Alert
          severity="error"
          action={
            <Button onClick={() => void milestones.refetch()}>Retry</Button>
          }
        >
          {apiError(milestones.error)}
        </Alert>
      )}
      {phases.error && (
        <Alert
          severity="error"
          action={<Button onClick={() => void phases.refetch()}>Retry</Button>}
        >
          {apiError(phases.error)}
        </Alert>
      )}
      {submit.error && (
        <Alert severity="error" onClose={() => submit.reset()}>
          {apiError(submit.error)}
        </Alert>
      )}
      {milestones.data &&
        (milestones.data.length ? (
          <TableContainer component={Paper} variant="outlined">
            <Table size="small" aria-label="Milestones">
              <TableHead>
                <TableRow>
                  <TableCell>Milestone</TableCell>
                  <TableCell>Phase</TableCell>
                  <TableCell>Due date</TableCell>
                  <TableCell>Status</TableCell>
                  {canSubmit && <TableCell align="right">Actions</TableCell>}
                </TableRow>
              </TableHead>
              <TableBody>
                {milestones.data.map((item) => {
                  const action =
                    item.status !== "completed" &&
                    item.status !== "pending_approval";
                  return (
                    <TableRow key={item._id}>
                      <TableCell>{item.title}</TableCell>
                      <TableCell>
                        {phaseNames.get(item.phaseId) ?? "—"}
                      </TableCell>
                      <TableCell>{workDate(item.dueDate)}</TableCell>
                      <TableCell>
                        <Stack direction="row" spacing={0.5}>
                          <Chip
                            size="small"
                            variant="outlined"
                            label={workLabel(item.status)}
                          />
                          {item.delayed && (
                            <Chip
                              size="small"
                              color="warning"
                              variant="outlined"
                              label="Delayed"
                            />
                          )}
                        </Stack>
                      </TableCell>
                      {canSubmit && (
                        <TableCell align="right">
                          {action && manage && (
                            <Button
                              aria-label={`Edit ${item.title}`}
                              onClick={() => {
                                save.reset();
                                setEditor(item);
                              }}
                            >
                              Edit
                            </Button>
                          )}
                          {action && (
                            <Button
                              aria-label={`Submit ${item.title} for approval`}
                              disabled={submit.isPending}
                              onClick={() => submit.mutate(item._id)}
                            >
                              Submit for approval
                            </Button>
                          )}
                        </TableCell>
                      )}
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableContainer>
        ) : (
          <Alert severity="info">No milestones have been added.</Alert>
        ))}
      {editor && (
        <Dialog
          open
          fullWidth
          maxWidth="sm"
          onClose={save.isPending ? undefined : () => setEditor(null)}
          aria-labelledby="milestone-editor-title"
        >
          <DialogTitle id="milestone-editor-title">
            {milestone ? "Edit milestone" : "Add milestone"}
          </DialogTitle>
          <DialogContent dividers>
            <Stack
              component="form"
              spacing={2}
              onSubmit={(event: FormEvent<HTMLFormElement>) => {
                event.preventDefault();
                save.mutate(new FormData(event.currentTarget));
              }}
            >
              <TextField
                name="title"
                label="Milestone title"
                defaultValue={milestone?.title}
                required
                slotProps={{ htmlInput: { maxLength: 120 } }}
              />
              <TextField
                name="description"
                label="Description"
                defaultValue={milestone?.description}
                multiline
                minRows={2}
                slotProps={{ htmlInput: { maxLength: 2000 } }}
              />
              <TextField
                name="phaseId"
                label="Phase"
                select
                defaultValue={milestone?.phaseId ?? ""}
                required
                slotProps={{
                  select: { native: true },
                  inputLabel: { shrink: true },
                }}
              >
                <option value="">Select a phase</option>
                {phases.data?.map((phase) => (
                  <option key={phase._id} value={phase._id}>
                    {phase.name}
                  </option>
                ))}
              </TextField>
              <TextField
                name="dueDate"
                label="Due date"
                type="date"
                defaultValue={dateInput(milestone?.dueDate)}
                required
                slotProps={{ inputLabel: { shrink: true } }}
              />
              <TextField
                name="status"
                label="Status"
                select
                defaultValue={
                  milestone?.status === "in_progress"
                    ? "in_progress"
                    : "pending"
                }
                slotProps={{
                  select: { native: true },
                  inputLabel: { shrink: true },
                }}
              >
                <option value="pending">Pending</option>
                <option value="in_progress">In progress</option>
              </TextField>
              {save.error && (
                <Alert severity="error">{apiError(save.error)}</Alert>
              )}
              <Stack
                direction="row"
                spacing={1}
                sx={{ justifyContent: "flex-end" }}
              >
                <Button
                  onClick={() => setEditor(null)}
                  disabled={save.isPending}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="contained"
                  loading={save.isPending}
                >
                  Save milestone
                </Button>
              </Stack>
            </Stack>
          </DialogContent>
        </Dialog>
      )}
    </Stack>
  );
}

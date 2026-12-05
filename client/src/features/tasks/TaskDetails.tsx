import { DocumentsWorkspace } from "../collaboration/DocumentsWorkspace";
import {
  Alert,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  LinearProgress,
  Paper,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { api, apiError, getData } from "../../api/client";
import { saveWork, workList } from "../../api/project-work";
import { ConfirmDelete } from "../../components/ConfirmDelete";
import {
  taskStatusNames,
  taskStatuses,
  workDate,
  workLabel,
  type Task,
  type TaskComment,
  type TaskStatus,
} from "../../types/work";

export function TaskDetails({
  id,
  busy,
  statusError,
  onStatusChange,
  onEdit,
  onClose,
}: {
  id: string;
  busy: boolean;
  statusError?: string;
  onStatusChange: (task: Task, status: TaskStatus) => void;
  onEdit: () => void;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [comment, setComment] = useState("");
  const [confirm, setConfirm] = useState(false);
  const detail = useQuery({
    queryKey: ["tasks", "detail", id],
    queryFn: ({ signal }) => getData<Task>(`/tasks/${id}`, signal),
  });
  const task = detail.data;
  const comments = useQuery({
    queryKey: ["tasks", "comments", id, page],
    enabled: Boolean(task),
    queryFn: ({ signal }) =>
      workList<TaskComment>(
        `/tasks/${id}/comments`,
        { page, limit: 10 },
        signal,
      ),
  });
  const add = useMutation({
    mutationFn: (content: string) =>
      saveWork<TaskComment>("post", `/tasks/${id}/comments`, { content }),
    onSuccess: async () => {
      setComment("");
      setPage(1);
      await queryClient.invalidateQueries({
        queryKey: ["tasks", "comments", id],
      });
    },
  });
  const remove = useMutation({
    mutationFn: (version: number) =>
      api.delete(`/tasks/${id}`, { params: { version } }),
    onSuccess: () => {
      onClose();
      return Promise.all([
        queryClient.invalidateQueries({ queryKey: ["tasks"] }),
        queryClient.invalidateQueries({ queryKey: ["projects"] }),
      ]);
    },
    onError: () => {
      setConfirm(false);
      return queryClient.invalidateQueries({
        queryKey: ["tasks", "detail", id],
      });
    },
  });

  return (
    <>
      <Dialog
        open
        fullWidth
        maxWidth="sm"
        onClose={onClose}
        aria-labelledby="task-detail-title"
      >
        <DialogTitle id="task-detail-title">
          {task?.title ?? "Task details"}
        </DialogTitle>
        <DialogContent dividers>
          {detail.isPending && <LinearProgress aria-label="Loading task" />}
          {detail.error && (
            <Alert severity="error">{apiError(detail.error)}</Alert>
          )}
          {task && !detail.isError && (
            <Stack spacing={2}>
              <div>
                <Typography variant="body2" color="text.secondary">
                  {task.projectName}
                </Typography>
                {task.description && (
                  <Typography
                    sx={{ whiteSpace: "pre-wrap", mt: 1 }}
                    variant="body2"
                  >
                    {task.description}
                  </Typography>
                )}
              </div>
              <Stack direction="row" sx={{ gap: 0.5, flexWrap: "wrap" }}>
                <Chip size="small" label={taskStatusNames[task.status]} />
                <Chip
                  size="small"
                  variant="outlined"
                  label={`${workLabel(task.priority)} priority`}
                />
                {task.blocked && (
                  <Chip
                    size="small"
                    color="warning"
                    variant="outlined"
                    label="Blocked"
                  />
                )}
                {task.overdue && (
                  <Chip
                    size="small"
                    color="error"
                    variant="outlined"
                    label="Overdue"
                  />
                )}
              </Stack>
              <Typography variant="body2">
                Due {workDate(task.dueDate)}
                {task.completedAt
                  ? ` · Completed ${workDate(task.completedAt)}`
                  : ""}
              </Typography>
              {(task.phaseName || task.milestoneTitle) && (
                <Typography variant="body2">
                  {[task.phaseName, task.milestoneTitle]
                    .filter(Boolean)
                    .join(" · ")}
                </Typography>
              )}
              <Typography variant="body2">
                Assignees{" "}
                {task.assignees.map(({ name }) => name).join(", ") ||
                  "Unassigned"}
              </Typography>
              {task.dependencies.length > 0 && (
                <div>
                  <Typography component="h3" variant="subtitle2">
                    Prerequisites
                  </Typography>
                  <ul className="list-disc pl-5 text-sm">
                    {task.dependencies.map((item) => (
                      <li key={item.id}>
                        {item.title} · {taskStatusNames[item.status]}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <Stack
                direction="row"
                spacing={1}
                sx={{ alignItems: "center", flexWrap: "wrap" }}
              >
                {task.canChangeStatus && (
                  <TextField
                    id="task-detail-status"
                    select
                    label="Change status"
                    value={task.status}
                    disabled={busy}
                    onChange={(event) => {
                      const value = taskStatuses.find(
                        (status) => status === event.target.value,
                      );
                      if (value) onStatusChange(task, value);
                    }}
                    slotProps={{
                      select: { native: true },
                      inputLabel: { shrink: true },
                    }}
                  >
                    {taskStatuses.map((status) => (
                      <option key={status} value={status}>
                        {taskStatusNames[status]}
                      </option>
                    ))}
                  </TextField>
                )}
                {task.canEdit && (
                  <Button onClick={onEdit} disabled={busy}>
                    Edit task
                  </Button>
                )}
                {task.canEdit && (
                  <Button
                    color="error"
                    onClick={() => {
                      remove.reset();
                      setConfirm(true);
                    }}
                    disabled={busy}
                  >
                    Delete task
                  </Button>
                )}
              </Stack>
              {statusError && <Alert severity="warning">{statusError}</Alert>}
              {remove.error && (
                <Alert severity="error">{apiError(remove.error)}</Alert>
              )}
              <Divider />
              <DocumentsWorkspace
                projectId={task.projectId}
                attachment={{ resourceType: "task", resourceId: task.id }}
                canUpload={task.canComment || task.canEdit}
              />
              <Divider />
              <Typography component="h3" variant="subtitle1">
                Comments
              </Typography>
              {task.canComment && (
                <Stack
                  component="form"
                  spacing={1}
                  onSubmit={(event: FormEvent<HTMLFormElement>) => {
                    event.preventDefault();
                    if (comment.trim()) add.mutate(comment.trim());
                  }}
                >
                  <TextField
                    label="Comment"
                    multiline
                    minRows={2}
                    value={comment}
                    onChange={(event) => setComment(event.target.value)}
                    slotProps={{ htmlInput: { maxLength: 2000 } }}
                  />
                  <Button
                    variant="contained"
                    type="submit"
                    loading={add.isPending}
                    disabled={!comment.trim()}
                    sx={{ alignSelf: "flex-start" }}
                  >
                    Add comment
                  </Button>
                </Stack>
              )}
              {add.error && (
                <Alert severity="error">{apiError(add.error)}</Alert>
              )}
              {comments.isPending && (
                <LinearProgress aria-label="Loading comments" />
              )}
              {comments.error && (
                <Alert
                  severity="error"
                  action={
                    <Button onClick={() => void comments.refetch()}>
                      Retry
                    </Button>
                  }
                >
                  {apiError(comments.error)}
                </Alert>
              )}
              {comments.data && !comments.data.data.length && (
                <Typography variant="body2" color="text.secondary">
                  No comments yet.
                </Typography>
              )}
              {comments.data?.data.map((item) => (
                <Paper key={item.id} variant="outlined" sx={{ p: 1.5 }}>
                  <Typography variant="caption" color="text.secondary">
                    {item.authorName} ·{" "}
                    {new Date(item.createdAt).toLocaleString()}
                  </Typography>
                  <Typography
                    variant="body2"
                    sx={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}
                  >
                    {item.content}
                  </Typography>
                </Paper>
              ))}
              {comments.data && comments.data.pagination.totalPages > 1 && (
                <Stack
                  direction="row"
                  spacing={1}
                  sx={{ alignItems: "center" }}
                >
                  <Button
                    disabled={page === 1}
                    onClick={() => setPage(page - 1)}
                  >
                    Previous comments
                  </Button>
                  <Typography variant="caption">
                    {page} of {comments.data.pagination.totalPages}
                  </Typography>
                  <Button
                    disabled={page >= comments.data.pagination.totalPages}
                    onClick={() => setPage(page + 1)}
                  >
                    Next comments
                  </Button>
                </Stack>
              )}
            </Stack>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>Close</Button>
        </DialogActions>
      </Dialog>
      {confirm && task && (
        <ConfirmDelete
          name={task.title}
          busy={remove.isPending}
          onCancel={() => setConfirm(false)}
          onConfirm={() => remove.mutate(task.version)}
        />
      )}
    </>
  );
}

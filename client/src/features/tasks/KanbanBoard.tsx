import {
  DndContext,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  Alert,
  Button,
  Chip,
  IconButton,
  LinearProgress,
  Paper,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { useQueries } from "@tanstack/react-query";
import { GripVertical } from "lucide-react";
import { useEffect, useState } from "react";
import { apiError } from "../../api/client";
import { getTasks } from "../../api/project-work";
import type { Paged } from "../../types/api";
import {
  taskStatuses,
  taskStatusNames,
  workDate,
  workLabel,
  type ListParams,
  type Task,
  type TaskStatus,
} from "../../types/work";

export const boardPageSize = 10;
const startingPages = { todo: 1, in_progress: 1, in_review: 1, done: 1 };

function TaskCard({
  task,
  blockedBySave,
  onOpen,
  onStatusChange,
}: {
  task: Task;
  blockedBySave: boolean;
  onOpen: (id: string) => void;
  onStatusChange: (task: Task, status: TaskStatus) => void;
}) {
  const {
    listeners,
    attributes,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    isDragging,
  } = useDraggable({
    id: task.id,
    disabled: !task.canChangeStatus || blockedBySave,
  });
  return (
    <Paper
      ref={setNodeRef}
      variant="outlined"
      sx={{ p: 1.5, position: "relative", zIndex: isDragging ? 1 : undefined }}
      style={
        transform
          ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)` }
          : undefined
      }
    >
      <Stack spacing={1}>
        <Stack
          direction="row"
          spacing={0.5}
          sx={{ alignItems: "flex-start", justifyContent: "space-between" }}
        >
          <Button
            onClick={() => onOpen(task.id)}
            sx={{
              textAlign: "left",
              px: 0,
              justifyContent: "flex-start",
              overflowWrap: "anywhere",
            }}
          >
            {task.title}
          </Button>
          {task.canChangeStatus && (
            <IconButton
              {...attributes}
              {...listeners}
              ref={setActivatorNodeRef}
              disabled={blockedBySave}
              aria-label={`Drag ${task.title}`}
              size="small"
              sx={{
                touchAction: "none",
                cursor: isDragging ? "grabbing" : "grab",
              }}
            >
              <GripVertical size={17} />
            </IconButton>
          )}
        </Stack>
        <Typography variant="caption" color="text.secondary">
          {task.projectName}
        </Typography>
        <Typography variant="caption">
          {task.assignees.map((person) => person.name).join(", ") ||
            "Unassigned"}{" "}
          · Due {workDate(task.dueDate)}
        </Typography>
        <Stack direction="row" sx={{ gap: 0.5, flexWrap: "wrap" }}>
          <Chip
            size="small"
            variant="outlined"
            label={workLabel(task.priority)}
          />
          {task.overdue && (
            <Chip
              size="small"
              variant="outlined"
              color="error"
              label="Overdue"
            />
          )}
          {task.blocked && (
            <Chip
              size="small"
              variant="outlined"
              color="warning"
              label="Blocked"
            />
          )}
        </Stack>
        {task.canChangeStatus && (
          <TextField
            id={`move-task-${task.id}`}
            select
            label={`Move ${task.title}`}
            value={task.status}
            disabled={blockedBySave}
            onChange={(event) => {
              const status = taskStatuses.find(
                (item) => item === event.target.value,
              );
              if (status) onStatusChange(task, status);
            }}
            slotProps={{
              select: { native: true },
              inputLabel: { shrink: true },
            }}
          >
            {taskStatuses.map((status) => (
              <option value={status} key={status}>
                {taskStatusNames[status]}
              </option>
            ))}
          </TextField>
        )}
      </Stack>
    </Paper>
  );
}

function BoardColumn({
  status,
  data,
  pending,
  error,
  page,
  onPage,
  onRetry,
  onOpen,
  onStatusChange,
  busy,
}: {
  status: TaskStatus;
  data?: Paged<Task>;
  pending: boolean;
  error?: string;
  page: number;
  onPage: (page: number) => void;
  onRetry: () => void;
  onOpen: (id: string) => void;
  onStatusChange: (task: Task, status: TaskStatus) => void;
  busy: boolean;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: status });
  const total = data?.pagination.total;
  const lastPage = Math.max(data?.pagination.totalPages ?? page, 1);
  useEffect(() => {
    if (!busy && !pending && !error && page > lastPage) onPage(lastPage);
  }, [busy, pending, error, page, lastPage, onPage]);
  return (
    <Paper
      ref={setNodeRef}
      component="section"
      aria-label={taskStatusNames[status]}
      variant="outlined"
      sx={{
        p: 1.5,
        bgcolor: isOver ? "action.hover" : "background.default",
        minHeight: 240,
        minWidth: 0,
      }}
    >
      <Stack spacing={1.25}>
        <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
          <Typography component="h3" variant="subtitle2">
            {taskStatusNames[status]}
          </Typography>
          {total !== undefined && <Chip size="small" label={total} />}
        </Stack>
        {pending && (
          <LinearProgress aria-label={`Loading ${taskStatusNames[status]}`} />
        )}
        {error && (
          <Alert
            severity="error"
            action={<Button onClick={onRetry}>Retry</Button>}
          >
            {error}
          </Alert>
        )}
        {data?.data.map((task) => (
          <TaskCard
            key={task.id}
            task={task}
            blockedBySave={busy}
            onOpen={onOpen}
            onStatusChange={onStatusChange}
          />
        ))}
        {data && !total && (
          <Typography variant="body2" color="text.secondary">
            No tasks
          </Typography>
        )}
        {(page > 1 || (total ?? 0) > boardPageSize) && (
          <Stack
            direction="row"
            spacing={0.5}
            sx={{ alignItems: "center", justifyContent: "space-between" }}
          >
            <Button
              disabled={page <= 1 || busy}
              onClick={() => onPage(page - 1)}
              aria-label={`Previous ${taskStatusNames[status]} page`}
            >
              Previous
            </Button>
            <Typography variant="caption">
              {page} / {lastPage}
            </Typography>
            <Button
              disabled={!data || page >= data.pagination.totalPages || busy}
              onClick={() => onPage(page + 1)}
              aria-label={`Next ${taskStatusNames[status]} page`}
            >
              Next
            </Button>
          </Stack>
        )}
      </Stack>
    </Paper>
  );
}

export function KanbanBoard({
  params,
  busy,
  onOpen,
  onStatusChange,
}: {
  params: ListParams;
  busy: boolean;
  onOpen: (id: string) => void;
  onStatusChange: (task: Task, status: TaskStatus) => void;
}) {
  const [pages, setPages] = useState(startingPages);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 7 } }),
  );
  const columns = useQueries({
    queries: taskStatuses.map((status) => ({
      queryKey: ["tasks", "board", params, status, pages[status]],
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        getTasks(
          { ...params, status, page: pages[status], limit: boardPageSize },
          signal,
        ),
    })),
  });
  return (
    <DndContext
      sensors={sensors}
      onDragEnd={({ active, over }) => {
        if (!over || busy) return;
        const status = taskStatuses.find((item) => item === over.id);
        const task = columns
          .flatMap((column) => column.data?.data ?? [])
          .find((item) => item.id === active.id);
        if (status && task?.canChangeStatus && task.status !== status)
          onStatusChange(task, status);
      }}
    >
      <div className="overflow-x-auto pb-2" aria-label="Kanban board">
        <div className="grid grid-cols-4 gap-3" style={{ minWidth: "62rem" }}>
          {taskStatuses.map((status, index) => {
            const column = columns[index];
            return (
              <BoardColumn
                key={status}
                status={status}
                busy={busy}
                data={column.data}
                pending={column.isPending}
                error={column.error ? apiError(column.error) : undefined}
                page={pages[status]}
                onOpen={onOpen}
                onStatusChange={onStatusChange}
                onRetry={() => void column.refetch()}
                onPage={(page) =>
                  setPages((current) => ({ ...current, [status]: page }))
                }
              />
            );
          })}
        </div>
      </div>
    </DndContext>
  );
}

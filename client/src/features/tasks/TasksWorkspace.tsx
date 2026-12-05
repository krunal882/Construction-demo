import { useSearchParams } from "react-router";
import {
  Alert,
  Autocomplete,
  Box,
  Button,
  Chip,
  Paper,
  Stack,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
} from "@mui/material";
import { DataGrid, type GridColDef } from "@mui/x-data-grid";
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useRef, useState } from "react";
import { apiError, getData } from "../../api/client";
import { getTasks, saveWork, workList } from "../../api/project-work";
import { PageHeader } from "../../components/Controls";
import { SearchField } from "../../components/Filters";
import { useAuth } from "../../context/AuthContext";
import { useListFilters } from "../../hooks/useListFilters";
import type { Paged } from "../../types/api";
import {
  priorities,
  taskStatuses,
  taskStatusNames,
  workDate,
  workLabel,
  type ListParams,
  type Milestone,
  type Person,
  type Phase,
  type Project,
  type Task,
  type TaskStatus,
} from "../../types/work";
import { ProjectPicker, type ProjectOption } from "../projects/ProjectPicker";
import { KanbanBoard, boardPageSize } from "./KanbanBoard";
import { TaskDetails } from "./TaskDetails";
import { TaskForm } from "./TaskForm";

function AssigneeFilter({
  projectId,
  value,
  onChange,
}: {
  projectId?: string;
  value: Person | null;
  onChange: (person: Person | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const options = useQuery({
    queryKey: ["tasks", "assignee-options", projectId, search],
    enabled: open,
    queryFn: ({ signal }) =>
      workList<Person>(
        "/tasks/assignee-options",
        { projectId, search, limit: 20 },
        signal,
      ),
  });
  return (
    <Autocomplete<Person>
      value={value}
      options={options.data?.data ?? []}
      onOpen={() => setOpen(true)}
      onClose={() => {
        setOpen(false);
        setSearch("");
      }}
      onInputChange={(_event, input, reason) => {
        if (reason === "input" || reason === "clear")
          setSearch(input.trim().slice(0, 100));
      }}
      onChange={(_event, person) => onChange(person)}
      getOptionLabel={(person) => person.name}
      getOptionKey={(person) => person.id}
      isOptionEqualToValue={(a, b) => a.id === b.id}
      filterOptions={(items) => items}
      loading={options.isFetching}
      noOptionsText={
        options.error ? apiError(options.error) : "No matching assignees"
      }
      renderInput={(params) => (
        <TextField {...params} label="Assignee" placeholder="All assignees" />
      )}
    />
  );
}

function useTaskMovement(boardParams: ListParams) {
  const queryClient = useQueryClient();
  const moving = useRef(false);
  const move = useMutation({
    mutationKey: ["tasks", "move"],
    mutationFn: ({ task, status }: { task: Task; status: TaskStatus }) =>
      saveWork<Task>("patch", `/tasks/${task.id}/status`, {
        status,
        version: task.version,
      }),
    onMutate: async ({ task, status }) => {
      await queryClient.cancelQueries({ queryKey: ["tasks"] });
      const board = queryClient.getQueriesData<Paged<Task>>({
        queryKey: ["tasks", "board", boardParams],
      });
      const detailKey = ["tasks", "detail", task.id];
      const detail = queryClient.getQueryData<Task>(detailKey);
      const overdue =
        status !== "done" &&
        task.dueDate.slice(0, 10) < new Date().toISOString().slice(0, 10);
      const updated = { ...task, status, overdue };
      if (detail) queryClient.setQueryData(detailKey, updated);
      for (const [key, page] of board) {
        if (!page) continue;
        const source = key[3] === task.status;
        const destination =
          key[3] === status &&
          (!boardParams.overdue || boardParams.overdue === String(overdue));
        if (!source && !destination) continue;
        const total = Math.max(0, page.pagination.total + (source ? -1 : 1));
        const data = page.data.filter((item) => item.id !== task.id);
        if (destination && key[4] === 1) data.unshift(updated);
        queryClient.setQueryData(key, {
          data: data.slice(0, boardPageSize),
          success: true,
          pagination: {
            ...page.pagination,
            total,
            totalPages: Math.ceil(total / boardPageSize),
          },
        });
      }
      return {
        board,
        detail,
        detailKey,
        optimisticDetail: queryClient.getQueryData(detailKey),
        optimisticPages: board.map(([key]) => queryClient.getQueryData(key)),
      };
    },
    onError: (_error, _variables, snapshot) => {
      if (!snapshot) return;
      snapshot.board.forEach(([key, data], index) => {
        if (
          data &&
          queryClient.getQueryData(key) === snapshot.optimisticPages[index]
        )
          queryClient.setQueryData(key, data);
      });
      if (
        snapshot.detail &&
        queryClient.getQueryData(snapshot.detailKey) ===
          snapshot.optimisticDetail
      )
        queryClient.setQueryData(snapshot.detailKey, snapshot.detail);
    },
    onSuccess: (updated) => {
      queryClient.setQueryData<Task>(
        ["tasks", "detail", updated.id],
        (current) =>
          current && current.version > updated.version ? current : updated,
      );
      queryClient.setQueriesData<Paged<Task>>(
        { queryKey: ["tasks", "board", boardParams] },
        (page) =>
          page && {
            ...page,
            data: page.data.map((task) =>
              task.id === updated.id && task.version <= updated.version
                ? updated
                : task,
            ),
          },
      );
    },
    onSettled: async () => {
      try {
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ["tasks"] }),
          queryClient.invalidateQueries({ queryKey: ["projects"] }),
        ]);
      } finally {
        moving.current = false;
      }
    },
  });
  return {
    busy: move.isPending,
    error: move.error ? apiError(move.error) : undefined,
    reset() {
      if (!moving.current) move.reset();
    },
    change(task: Task, status: TaskStatus) {
      if (moving.current || !task.canChangeStatus || task.status === status)
        return;
      moving.current = true;
      move.mutate({ task, status });
    },
  };
}

export function TasksWorkspace({ project }: { project?: Project }) {
  const { user } = useAuth();
  const filters = useListFilters("dueDate");
  const [selection, setSelection] = useState<ProjectOption | null>(null);
  const [priority, setPriority] = useState("");
  const [assignee, setAssignee] = useState<Person | null>(null);
  const [phase, setPhase] = useState("");
  const [milestone, setMilestone] = useState("");
  const [overdue, setOverdue] = useState("");
  const [view, setView] = useState<"board" | "list">(
    project ? "list" : "board",
  );
  const [search, setSearch] = useSearchParams();
  const detail = search.get("taskId");
  function setDetail(id: string | null) {
    setSearch(
      (previous) => {
        const next = new URLSearchParams(previous);
        if (id) next.set("taskId", id);
        else next.delete("taskId");
        return next;
      },
      { replace: true },
    );
  }
  const [editor, setEditor] = useState<string | null>(null);
  const selectedProject = project ?? selection;
  const projectId = selectedProject?.id;
  const contractor = user?.role === "contractor";
  const canCreate =
    user?.role === "organization_admin" ||
    user?.role === "project_manager" ||
    user?.role === "site_engineer";
  const planning = Boolean(projectId && !contractor);
  const phases = useQuery({
    queryKey: ["projects", projectId, "phases"],
    enabled: planning,
    queryFn: ({ signal }) =>
      getData<Phase[]>(`/projects/${projectId}/phases`, signal),
  });
  const milestones = useQuery({
    queryKey: ["projects", projectId, "milestones"],
    enabled: planning,
    queryFn: ({ signal }) =>
      getData<Milestone[]>(`/projects/${projectId}/milestones`, signal),
  });
  const boardParams = {
    projectId,
    search: filters.params.search,
    priority: priority || undefined,
    assigneeId: assignee?.id,
    phaseId: phase || undefined,
    milestoneId: milestone || undefined,
    overdue: overdue || undefined,
  };
  const listParams = { ...filters.params, ...boardParams };
  const list = useQuery({
    queryKey: ["tasks", "list", listParams],
    enabled: view === "list",
    queryFn: ({ signal }) => getTasks(listParams, signal),
    placeholderData: keepPreviousData,
  });
  const movement = useTaskMovement(boardParams);
  const openTask = (id: string) => {
    movement.reset();
    setDetail(id);
  };
  const columns: GridColDef<Task>[] = [
    {
      field: "title",
      headerName: "Task",
      flex: 1,
      minWidth: 220,
      renderCell: ({ row, tabIndex }) => (
        <Button tabIndex={tabIndex} onClick={() => openTask(row.id)}>
          {row.title}
        </Button>
      ),
    },
    ...(!project
      ? [
          {
            field: "projectName",
            headerName: "Project",
            minWidth: 180,
            flex: 1,
            sortable: false,
          },
        ]
      : []),
    {
      field: "status",
      headerName: "Status",
      width: 125,
      renderCell: ({ row }) => (
        <Chip size="small" label={taskStatusNames[row.status]} />
      ),
    },
    {
      field: "priority",
      headerName: "Priority",
      width: 100,
      valueFormatter: (value: string) => workLabel(value),
    },
    {
      field: "dueDate",
      headerName: "Due date",
      width: 130,
      valueFormatter: (value: string) => workDate(value),
    },
    {
      field: "assignees",
      headerName: "Assignees",
      width: 160,
      sortable: false,
      valueFormatter: (people: Person[]) =>
        people.map(({ name }) => name).join(", ") || "Unassigned",
    },
    {
      field: "blocked",
      headerName: "Flags",
      width: 170,
      sortable: false,
      renderCell: ({ row }) => (
        <Stack
          direction="row"
          spacing={0.5}
          sx={{ alignItems: "center", height: "100%" }}
        >
          {row.blocked && (
            <Chip
              size="small"
              color="warning"
              variant="outlined"
              label="Blocked"
            />
          )}
          {row.overdue && (
            <Chip
              size="small"
              color="error"
              variant="outlined"
              label="Overdue"
            />
          )}
        </Stack>
      ),
    },
  ];
  const lookupError = planning && (phases.error ?? milestones.error);
  const selectProps = {
    select: { native: true },
    inputLabel: { shrink: true },
  } as const;

  return (
    <>
      <PageHeader
        title={project ? "Project tasks" : "Tasks"}
        description="Review assignments and move work through each status."
        action={
          canCreate && (
            <Button
              variant="contained"
              startIcon={<Plus size={16} />}
              onClick={() => setEditor("new")}
            >
              Add task
            </Button>
          )
        }
      />
      <Paper variant="outlined" sx={{ mb: 2, p: 2 }}>
        <Stack spacing={2}>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <SearchField
              search={filters.search}
              onChange={filters.setSearch}
              placeholder="Task title"
            />
            {!project && (
              <ProjectPicker
                value={selection}
                onChange={(value) => {
                  setSelection(value);
                  setAssignee(null);
                  setPhase("");
                  setMilestone("");
                  filters.resetPage();
                }}
              />
            )}
            <TextField
              id="task-priority-filter"
              label="Priority"
              select
              value={priority}
              slotProps={selectProps}
              onChange={(event) => {
                setPriority(event.target.value);
                filters.resetPage();
              }}
            >
              <option value="">All priorities</option>
              {priorities.map((item) => (
                <option key={item} value={item}>
                  {workLabel(item)}
                </option>
              ))}
            </TextField>
            <TextField
              id="task-overdue-filter"
              label="Due status"
              select
              value={overdue}
              slotProps={selectProps}
              onChange={(event) => {
                setOverdue(event.target.value);
                filters.resetPage();
              }}
            >
              <option value="">Any due status</option>
              <option value="true">Overdue</option>
              <option value="false">Not overdue</option>
            </TextField>
            {view === "list" && (
              <TextField
                id="task-status-filter"
                label="Status"
                select
                value={filters.status}
                slotProps={selectProps}
                onChange={(event) => filters.changeStatus(event.target.value)}
              >
                <option value="">All statuses</option>
                {taskStatuses.map((item) => (
                  <option key={item} value={item}>
                    {taskStatusNames[item]}
                  </option>
                ))}
              </TextField>
            )}
            {!contractor && (
              <AssigneeFilter
                projectId={projectId}
                value={assignee}
                onChange={(person) => {
                  setAssignee(person);
                  filters.resetPage();
                }}
              />
            )}
            {planning && (
              <>
                <TextField
                  id="task-phase-filter"
                  label="Phase"
                  select
                  value={phase}
                  slotProps={selectProps}
                  onChange={(event) => {
                    setPhase(event.target.value);
                    setMilestone("");
                    filters.resetPage();
                  }}
                >
                  <option value="">All phases</option>
                  {phases.data?.map((item) => (
                    <option key={item._id} value={item._id}>
                      {item.name}
                    </option>
                  ))}
                </TextField>
                <TextField
                  id="task-milestone-filter"
                  label="Milestone"
                  select
                  value={milestone}
                  slotProps={selectProps}
                  onChange={(event) => {
                    setMilestone(event.target.value);
                    filters.resetPage();
                  }}
                >
                  <option value="">All milestones</option>
                  {milestones.data
                    ?.filter((item) => !phase || item.phaseId === phase)
                    .map((item) => (
                      <option key={item._id} value={item._id}>
                        {item.title}
                      </option>
                    ))}
                </TextField>
              </>
            )}
          </div>
          {lookupError && (
            <Alert severity="error">{apiError(lookupError)}</Alert>
          )}
          <ToggleButtonGroup
            size="small"
            exclusive
            value={view}
            aria-label="Task view"
            onChange={(_event, value: "board" | "list" | null) => {
              if (value) setView(value);
            }}
          >
            <ToggleButton value="board">Kanban</ToggleButton>
            <ToggleButton value="list">List</ToggleButton>
          </ToggleButtonGroup>
        </Stack>
      </Paper>
      {movement.error && !detail && (
        <Alert severity="warning" onClose={movement.reset} sx={{ mb: 2 }}>
          {movement.error}
        </Alert>
      )}
      {view === "board" ? (
        <KanbanBoard
          key={JSON.stringify(boardParams)}
          params={boardParams}
          busy={movement.busy}
          onOpen={openTask}
          onStatusChange={movement.change}
        />
      ) : (
        <Paper variant="outlined">
          {list.error && (
            <Alert
              severity="error"
              action={
                <Button onClick={() => void list.refetch()}>Retry</Button>
              }
            >
              {apiError(list.error)}
            </Alert>
          )}
          <Box
            sx={{
              minHeight: 245,
              maxHeight: 680,
              display: "flex",
              flexDirection: "column",
            }}
          >
            <DataGrid
              aria-label="Tasks"
              columns={columns}
              rows={list.isPlaceholderData ? [] : (list.data?.data ?? [])}
              loading={list.isFetching}
              rowCount={list.data?.pagination.total ?? 0}
              localeText={{ noRowsLabel: "No tasks found." }}
              {...filters.gridProps}
            />
          </Box>
        </Paper>
      )}
      {detail && !editor && (
        <TaskDetails
          id={detail}
          busy={movement.busy}
          statusError={movement.error}
          onStatusChange={movement.change}
          onClose={() => {
            setDetail(null);
            movement.reset();
          }}
          onEdit={() => setEditor(detail)}
        />
      )}
      {editor && (
        <TaskForm
          id={editor === "new" ? undefined : editor}
          project={selectedProject ?? undefined}
          onClose={() => setEditor(null)}
        />
      )}
    </>
  );
}

export function TasksPage() {
  return <TasksWorkspace />;
}

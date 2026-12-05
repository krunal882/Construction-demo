import {
  Alert,
  Autocomplete,
  Button,
  Dialog,
  DialogContent,
  DialogTitle,
  Stack,
  TextField,
} from "@mui/material";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { isAxiosError } from "axios";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { z } from "zod";
import { apiError, getData } from "../../api/client";
import { getTasks, saveWork } from "../../api/project-work";
import { useAuth } from "../../context/AuthContext";
import {
  dateInput,
  priorities,
  taskStatuses,
  taskStatusNames,
  workLabel,
  type Dependency,
  type Milestone,
  type Person,
  type Phase,
  type Task,
} from "../../types/work";
import { ProjectPicker, type ProjectOption } from "../projects/ProjectPicker";

const formSchema = z
  .object({
    title: z.string().trim().min(1, "Enter a task title").max(120),
    description: z.string().trim().max(2000),
    project: z.object({ id: z.string(), name: z.string() }).nullable(),
    phaseId: z.string(),
    milestoneId: z.string(),
    priority: z.enum(priorities),
    status: z.enum(taskStatuses),
    dueDate: z.iso.date("Enter a due date"),
    assignees: z.array(z.object({ id: z.string(), name: z.string() })).max(100),
    dependencies: z
      .array(
        z.object({
          id: z.string(),
          title: z.string(),
          status: z.enum(taskStatuses),
        }),
      )
      .max(100),
  })
  .refine((value) => value.project !== null, {
    path: ["project"],
    message: "Choose a project",
  });

const textFields = [
  { name: "title", label: "Task title" },
  { name: "description", label: "Description" },
  { name: "dueDate", label: "Due date", type: "date" },
] as const;

function sameIds(values: string[], previous: string[]) {
  return (
    values.length === previous.length &&
    values.every((id) => previous.includes(id))
  );
}

function TaskFields({
  task,
  project: selectedProject,
  busy,
  error,
  onSubmit,
  onClose,
}: {
  task?: Task;
  project?: ProjectOption;
  busy: boolean;
  error?: string;
  onSubmit: (input: object) => void;
  onClose: () => void;
}) {
  const { user } = useAuth();
  const engineer = user?.role === "site_engineer";
  const [baseTask] = useState(task);
  const [dependencyOpen, setDependencyOpen] = useState(false);
  const [search, setSearch] = useState("");
  const { control, handleSubmit, watch, setValue } = useForm<
    z.infer<typeof formSchema>
  >({
    resolver: zodResolver(formSchema),
    defaultValues: {
      project: task
        ? { id: task.projectId, name: task.projectName }
        : (selectedProject ?? null),
      title: task?.title ?? "",
      description: task?.description ?? "",
      phaseId: task?.phaseId ?? "",
      milestoneId: task?.milestoneId ?? "",
      priority: task?.priority ?? "medium",
      status: task?.status ?? "todo",
      dueDate: dateInput(task?.dueDate),
      assignees: task?.assignees ?? [],
      dependencies: task?.dependencies ?? [],
    },
  });
  const project = watch("project");
  const phaseId = watch("phaseId");
  const id = project?.id;
  const phases = useQuery({
    queryKey: ["projects", id, "phases"],
    enabled: Boolean(id),
    queryFn: ({ signal }) => getData<Phase[]>(`/projects/${id}/phases`, signal),
  });
  const milestones = useQuery({
    queryKey: ["projects", id, "milestones"],
    enabled: Boolean(id),
    queryFn: ({ signal }) =>
      getData<Milestone[]>(`/projects/${id}/milestones`, signal),
  });
  const team = useQuery({
    queryKey: ["projects", id, "team"],
    enabled: Boolean(id),
    queryFn: ({ signal }) => getData<Person[]>(`/projects/${id}/team`, signal),
  });
  const options = useQuery({
    queryKey: ["tasks", "dependency-options", id, search],
    enabled: Boolean(id && dependencyOpen),
    queryFn: ({ signal }) =>
      getTasks({ projectId: id, search, sort: "title", limit: 20 }, signal),
  });
  const assigneeOptions =
    team.data?.filter(
      (person) => person.isActive && (!engineer || person.id === user?.id),
    ) ?? [];

  function clearProjectFields() {
    setValue("phaseId", "");
    setValue("milestoneId", "");
    setValue("assignees", []);
    setValue("dependencies", []);
    setSearch("");
  }

  return (
    <Stack
      component="form"
      spacing={2}
      noValidate
      onSubmit={handleSubmit((values) => {
        const {
          project,
          assignees,
          dependencies,
          phaseId,
          milestoneId,
          ...details
        } = values;
        if (!project) return;
        const assigneeIds = assignees.map(({ id }) => id);
        const dependencyIds = dependencies.map(({ id }) => id);
        onSubmit({
          ...details,
          phaseId: phaseId || null,
          milestoneId: milestoneId || null,
          ...(!baseTask || !sameIds(assigneeIds, baseTask.assigneeIds)
            ? { assigneeIds }
            : {}),
          ...(!baseTask || !sameIds(dependencyIds, baseTask.dependencyIds)
            ? { dependencyIds }
            : {}),
          ...(baseTask
            ? { version: baseTask.version }
            : { projectId: project.id }),
        });
      })}
    >
      {task || selectedProject ? (
        <TextField
          label="Project"
          value={project?.name ?? ""}
          slotProps={{ input: { readOnly: true } }}
        />
      ) : (
        <Controller
          name="project"
          control={control}
          render={({ field, fieldState }) => (
            <ProjectPicker
              required
              value={field.value}
              error={fieldState.error?.message}
              onChange={(value) => {
                field.onChange(value);
                clearProjectFields();
              }}
            />
          )}
        />
      )}
      {textFields.map(({ name, label, ...input }) => (
        <Controller
          key={name}
          name={name}
          control={control}
          render={({ field: { ref, ...field }, fieldState }) => (
            <TextField
              {...field}
              {...input}
              inputRef={ref}
              label={label}
              required={name !== "description"}
              multiline={name === "description"}
              minRows={name === "description" ? 2 : undefined}
              slotProps={{
                inputLabel: { shrink: "type" in input ? true : undefined },
              }}
              error={Boolean(fieldState.error)}
              helperText={fieldState.error?.message}
            />
          )}
        />
      ))}
      <div className="grid gap-3 sm:grid-cols-2">
        <Controller
          name="priority"
          control={control}
          render={({ field: { ref, ...field } }) => (
            <TextField
              {...field}
              inputRef={ref}
              select
              label="Priority"
              slotProps={{
                select: { native: true },
                inputLabel: { shrink: true },
              }}
            >
              {priorities.map((item) => (
                <option key={item} value={item}>
                  {workLabel(item)}
                </option>
              ))}
            </TextField>
          )}
        />
        {!engineer && (
          <Controller
            name="status"
            control={control}
            render={({ field: { ref, ...field } }) => (
              <TextField
                {...field}
                inputRef={ref}
                select
                label="Status"
                slotProps={{
                  select: { native: true },
                  inputLabel: { shrink: true },
                }}
              >
                {taskStatuses.map((item) => (
                  <option key={item} value={item}>
                    {taskStatusNames[item]}
                  </option>
                ))}
              </TextField>
            )}
          />
        )}
        <Controller
          name="phaseId"
          control={control}
          render={({ field: { ref, onChange, ...field } }) => (
            <TextField
              {...field}
              inputRef={ref}
              select
              label="Phase"
              disabled={!id || phases.isPending}
              onChange={(event) => {
                onChange(event.target.value);
                setValue("milestoneId", "");
              }}
              slotProps={{
                select: { native: true },
                inputLabel: { shrink: true },
              }}
            >
              <option value="">No phase</option>
              {phases.data?.map((item) => (
                <option key={item._id} value={item._id}>
                  {item.name}
                </option>
              ))}
            </TextField>
          )}
        />
        <Controller
          name="milestoneId"
          control={control}
          render={({ field: { ref, ...field } }) => (
            <TextField
              {...field}
              inputRef={ref}
              select
              label="Milestone"
              disabled={!id || milestones.isPending}
              slotProps={{
                select: { native: true },
                inputLabel: { shrink: true },
              }}
            >
              <option value="">No milestone</option>
              {milestones.data
                ?.filter((item) => !phaseId || item.phaseId === phaseId)
                .map((item) => (
                  <option key={item._id} value={item._id}>
                    {item.title}
                  </option>
                ))}
            </TextField>
          )}
        />
      </div>
      <Controller
        name="assignees"
        control={control}
        render={({ field, fieldState }) => (
          <Autocomplete<Person, true>
            multiple
            filterSelectedOptions
            value={field.value}
            options={assigneeOptions}
            disabled={!id || busy}
            loading={team.isFetching}
            isOptionEqualToValue={(a, b) => a.id === b.id}
            getOptionLabel={(item) => item.name}
            getOptionKey={(item) => item.id}
            onChange={(_event, values) => field.onChange(values)}
            renderInput={(params) => (
              <TextField
                {...params}
                label="Assignees"
                error={Boolean(fieldState.error)}
                helperText={fieldState.error?.message}
              />
            )}
          />
        )}
      />
      <Controller
        name="dependencies"
        control={control}
        render={({ field, fieldState }) => (
          <Autocomplete<Dependency, true>
            multiple
            filterSelectedOptions
            value={field.value}
            options={(options.data?.data ?? []).filter(
              (item) => item.id !== task?.id,
            )}
            disabled={!id || busy}
            open={dependencyOpen}
            onOpen={() => setDependencyOpen(true)}
            onClose={() => {
              setDependencyOpen(false);
              setSearch("");
            }}
            onInputChange={(_event, value, reason) => {
              if (reason === "input" || reason === "clear")
                setSearch(value.trim().slice(0, 100));
            }}
            onChange={(_event, values) => field.onChange(values)}
            loading={options.isFetching}
            filterOptions={(items) => items}
            isOptionEqualToValue={(a, b) => a.id === b.id}
            getOptionKey={(item) => item.id}
            getOptionLabel={(item) => item.title}
            noOptionsText={
              options.isError ? apiError(options.error) : "No matching tasks"
            }
            renderInput={(params) => (
              <TextField
                {...params}
                label="Dependencies"
                error={Boolean(fieldState.error)}
                helperText={fieldState.error?.message}
              />
            )}
          />
        )}
      />
      {(phases.error || milestones.error || team.error) && (
        <Alert severity="error">
          {apiError(phases.error ?? milestones.error ?? team.error)}
        </Alert>
      )}
      {error && <Alert severity="error">{error}</Alert>}
      <Stack direction="row" spacing={1} sx={{ justifyContent: "flex-end" }}>
        <Button disabled={busy} onClick={onClose}>
          Cancel
        </Button>
        <Button variant="contained" type="submit" loading={busy}>
          Save task
        </Button>
      </Stack>
    </Stack>
  );
}

export function TaskForm({
  id,
  project,
  onClose,
}: {
  id?: string;
  project?: ProjectOption;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const task = useQuery({
    queryKey: ["tasks", "detail", id],
    enabled: Boolean(id),
    queryFn: ({ signal }) => getData<Task>(`/tasks/${id}`, signal),
  });
  const save = useMutation({
    mutationFn: (input: object) =>
      saveWork<Task>(
        id ? "patch" : "post",
        id ? `/tasks/${id}` : "/tasks",
        input,
      ),
    onSuccess: async (updated) => {
      queryClient.setQueryData(["tasks", "detail", updated.id], updated);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["tasks"] }),
        queryClient.invalidateQueries({ queryKey: ["projects"] }),
      ]);
      onClose();
    },
    onError: async (error) => {
      if (id && isAxiosError(error) && error.response?.status === 409) {
        await queryClient.invalidateQueries({ queryKey: ["tasks"] });
      }
    },
  });
  return (
    <Dialog
      open
      fullWidth
      maxWidth="sm"
      onClose={save.isPending ? undefined : onClose}
      aria-labelledby="task-form-title"
    >
      <DialogTitle id="task-form-title">
        {id ? "Edit task" : "Add task"}
      </DialogTitle>
      <DialogContent dividers>
        {id && task.isPending ? (
          <Alert severity="info">Loading task…</Alert>
        ) : id && task.isError ? (
          <Alert severity="error">{apiError(task.error)}</Alert>
        ) : (
          <TaskFields
            key={task.data?.id ?? "new"}
            task={task.data}
            project={project}
            busy={save.isPending}
            error={save.error ? apiError(save.error) : undefined}
            onSubmit={(input) => save.mutate(input)}
            onClose={onClose}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

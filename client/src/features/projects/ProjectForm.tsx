import { paiseInput, parsePaise } from "../../utils/money";
import {
  Alert,
  Button,
  Dialog,
  DialogContent,
  DialogTitle,
  Stack,
  TextField,
} from "@mui/material";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { z } from "zod";
import { apiError } from "../../api/client";
import { saveWork } from "../../api/project-work";
import {
  dateInput,
  projectStatuses,
  workLabel,
  type Person,
  type Project,
} from "../../types/work";
import { TeamPicker } from "./TeamPicker";

const projectForm = z
  .object({
    name: z.string().trim().min(1, "Enter a project name").max(120),
    location: z.string().trim().min(1, "Enter a location").max(180),
    description: z.string().trim().max(2000),
    startDate: z.iso.date("Enter a start date"),
    expectedCompletionDate: z.iso.date("Enter an expected completion date"),
    status: z.enum(projectStatuses),
    budget: z.string().trim().optional(),
  })
  .refine((input) => input.expectedCompletionDate >= input.startDate, {
    path: ["expectedCompletionDate"],
    message: "Expected completion must be on or after the start date",
  });

const fields = [
  { name: "name", label: "Name" },
  { name: "location", label: "Location" },
  { name: "description", label: "Description" },
  { name: "startDate", label: "Start date", type: "date" },
  {
    name: "expectedCompletionDate",
    label: "Expected completion",
    type: "date",
  },
  { name: "budget", label: "Budget (₹)" },
] as const;

export function ProjectForm({
  project,
  canSetBudget,
  onClose,
}: {
  project?: Project;
  canSetBudget: boolean;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [team, setTeam] = useState<Person[]>([]);
  const { control, handleSubmit, setError } = useForm<
    z.infer<typeof projectForm>
  >({
    resolver: zodResolver(projectForm),
    defaultValues: {
      name: project?.name ?? "",
      location: project?.location ?? "",
      description: project?.description ?? "",
      startDate: dateInput(project?.startDate),
      expectedCompletionDate: dateInput(project?.expectedCompletionDate),
      status: project?.status ?? "planned",
      ...(canSetBudget && {
        budget:
          project?.budget === undefined ? "0" : paiseInput(project.budget),
      }),
    },
  });
  const save = useMutation({
    mutationFn: (input: object) =>
      saveWork<Project>(
        project ? "patch" : "post",
        project ? `/projects/${project.id}` : "/projects",
        input,
      ),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["projects"] }),
        queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
        queryClient.invalidateQueries({ queryKey: ["finance"] }),
      ]);
      onClose();
    },
  });
  const submit = handleSubmit(({ budget, ...values }) => {
    const amountPaise = budget === undefined ? undefined : parsePaise(budget);
    if (canSetBudget && amountPaise === undefined) {
      setError(
        "budget",
        {
          message: "Enter a non-negative amount with up to two decimal places",
        },
        { shouldFocus: true },
      );
      return;
    }
    save.mutate({
      ...values,
      ...(canSetBudget && budget !== undefined && { budget: amountPaise }),
      ...(!project && { teamMembers: team.map(({ id }) => id) }),
    });
  });

  return (
    <Dialog
      open
      fullWidth
      maxWidth="sm"
      onClose={save.isPending ? undefined : onClose}
      aria-labelledby="project-form-title"
    >
      <DialogTitle id="project-form-title">
        {project ? "Edit project" : "Add project"}
      </DialogTitle>
      <DialogContent dividers>
        <Stack component="form" spacing={2} noValidate onSubmit={submit}>
          {fields
            .filter(({ name }) => name !== "budget" || canSetBudget)
            .map(({ name, label, ...input }) => (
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
                      inputLabel: {
                        shrink: "type" in input ? true : undefined,
                      },
                      htmlInput:
                        name === "budget"
                          ? { inputMode: "decimal" }
                          : undefined,
                    }}
                    error={Boolean(fieldState.error)}
                    helperText={fieldState.error?.message}
                  />
                )}
              />
            ))}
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
                {projectStatuses.map((status) => (
                  <option key={status} value={status}>
                    {workLabel(status)}
                  </option>
                ))}
              </TextField>
            )}
          />
          {!project && (
            <TeamPicker
              value={team}
              onChange={setTeam}
              disabled={save.isPending}
            />
          )}
          {save.error && <Alert severity="error">{apiError(save.error)}</Alert>}
          <Stack
            direction="row"
            spacing={1}
            sx={{ justifyContent: "flex-end" }}
          >
            <Button onClick={onClose} disabled={save.isPending}>
              Cancel
            </Button>
            <Button variant="contained" type="submit" loading={save.isPending}>
              Save project
            </Button>
          </Stack>
        </Stack>
      </DialogContent>
    </Dialog>
  );
}

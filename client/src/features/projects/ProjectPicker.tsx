import { Autocomplete, TextField } from "@mui/material";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { apiError } from "../../api/client";
import { getProjects } from "../../api/project-work";
import type { Project } from "../../types/work";

export type ProjectOption = Pick<Project, "id" | "name">;

export function ProjectPicker({
  value,
  onChange,
  required = false,
  organizationId,
  error,
}: {
  value: ProjectOption | null;
  onChange: (value: ProjectOption | null) => void;
  required?: boolean;
  organizationId?: string;
  error?: string;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const options = useQuery({
    queryKey: ["projects", "options", organizationId, search],
    queryFn: ({ signal }) =>
      getProjects({ organizationId, search, limit: 20 }, signal),
    enabled: open,
  });
  return (
    <Autocomplete<ProjectOption>
      fullWidth
      value={value}
      options={options.data?.data ?? []}
      getOptionLabel={(item) => item.name}
      getOptionKey={(item) => item.id}
      isOptionEqualToValue={(a, b) => a.id === b.id}
      filterOptions={(items) => items}
      onOpen={() => setOpen(true)}
      onClose={() => {
        setOpen(false);
        setSearch("");
      }}
      onInputChange={(_event, value, reason) => {
        if (reason === "input" || reason === "clear")
          setSearch(value.trim().slice(0, 100));
      }}
      onChange={(_event, item) => onChange(item)}
      loading={options.isFetching}
      noOptionsText={
        options.isError ? apiError(options.error) : "No matching projects"
      }
      renderInput={(params) => (
        <TextField
          {...params}
          label="Project"
          required={required}
          error={Boolean(error)}
          helperText={error}
          placeholder={required ? "Search projects" : "All projects"}
        />
      )}
    />
  );
}

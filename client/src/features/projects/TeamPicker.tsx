import { Autocomplete, TextField } from "@mui/material";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { apiError } from "../../api/client";
import { workList } from "../../api/project-work";
import { roles } from "../../types/api";
import type { Person } from "../../types/work";

export function TeamPicker({
  value,
  onChange,
  disabled = false,
}: {
  value: Person[];
  onChange: (people: Person[]) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const options = useQuery({
    queryKey: ["projects", "team-options", search],
    queryFn: ({ signal }) =>
      workList<Person>("/projects/team-options", { search, limit: 20 }, signal),
    enabled: open,
  });
  return (
    <Autocomplete<Person, true>
      multiple
      fullWidth
      filterSelectedOptions
      disabled={disabled}
      value={value}
      options={options.data?.data ?? []}
      getOptionLabel={(user) =>
        user.role ? `${user.name} · ${roles[user.role]}` : user.name
      }
      getOptionKey={(user) => user.id}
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
      onChange={(_event, people) => onChange(people)}
      loading={options.isFetching}
      noOptionsText={
        options.isError ? apiError(options.error) : "No matching eligible users"
      }
      renderInput={(params) => (
        <TextField
          {...params}
          label="Team members"
          placeholder="Search eligible users"
        />
      )}
    />
  );
}

import { Autocomplete, TextField } from "@mui/material";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api, apiError } from "../api/client";
import type { Organization, Paged } from "../types/api";

export type OrganizationOption = Pick<Organization, "_id" | "name">;

export function OrganizationPicker({
  value,
  onChange,
  activeOnly = false,
  error,
  onBlur,
  inputRef,
}: {
  value: OrganizationOption | null;
  onChange: (value: OrganizationOption | null) => void;
  activeOnly?: boolean;
  error?: string;
  onBlur?: () => void;
  inputRef?: (element: HTMLInputElement | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const status = activeOnly ? "active" : undefined;
  const options = useQuery({
    queryKey: ["organizations", "options", status, search],
    enabled: open,
    queryFn: async ({ signal }) =>
      (
        await api.get<Paged<Organization>>("/organizations", {
          params: { limit: 20, search, status },
          signal,
        })
      ).data.data,
  });

  return (
    <Autocomplete<OrganizationOption>
      fullWidth
      open={open}
      onOpen={() => setOpen(true)}
      onClose={() => {
        setOpen(false);
        setSearch("");
      }}
      value={value}
      options={options.data ?? []}
      getOptionLabel={(option) => option.name}
      getOptionKey={(option) => option._id}
      isOptionEqualToValue={(option, selected) => option._id === selected._id}
      filterOptions={(results) => results}
      onInputChange={(_event, input, reason) => {
        if (reason === "input" || reason === "clear")
          setSearch(input.trim().slice(0, 100));
      }}
      onChange={(_event, selected) => onChange(selected)}
      onBlur={onBlur}
      loading={options.isFetching}
      noOptionsText={
        options.isError ? apiError(options.error) : "No matching organizations"
      }
      renderInput={(params) => (
        <TextField
          {...params}
          label="Organization"
          inputRef={inputRef}
          error={Boolean(error)}
          helperText={error}
          placeholder={
            activeOnly ? "Search active organizations" : "All organizations"
          }
        />
      )}
    />
  );
}

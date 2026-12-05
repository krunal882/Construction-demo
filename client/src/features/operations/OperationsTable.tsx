import {
  Alert,
  Autocomplete,
  Box,
  Button,
  Chip,
  Paper,
  Stack,
  TextField,
} from "@mui/material";
import { DataGrid, type GridColDef } from "@mui/x-data-grid";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useId, useState, type ReactNode } from "react";
import { apiError } from "../../api/client";
import { workList } from "../../api/project-work";
import { SearchField } from "../../components/Filters";
import { useListFilters } from "../../hooks/useListFilters";
import type { PickerRecord } from "../../types/operations";
import { workLabel, type ListParams } from "../../types/work";

export function SelectFilter({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: readonly string[];
  onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <TextField
      id={id}
      select
      label={label}
      value={value}
      slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}
      onChange={(event) => onChange(event.target.value)}
    >
      <option value="">All</option>
      {options.map((item) => (
        <option key={item} value={item}>
          {workLabel(item)}
        </option>
      ))}
    </TextField>
  );
}

export type DateWindow = { from: string; to: string };
export const allDates = { from: "", to: "" };
export function dateParams(range: DateWindow) {
  return {
    from: range.from || undefined,
    to: range.to ? `${range.to}T23:59:59.999Z` : undefined,
  };
}

export function DateFilters({
  value,
  onChange,
}: {
  value: DateWindow;
  onChange: (value: DateWindow) => void;
}) {
  return (
    <>
      <TextField
        label="From date"
        type="date"
        value={value.from}
        slotProps={{ inputLabel: { shrink: true } }}
        onChange={(event) => onChange({ ...value, from: event.target.value })}
      />
      <TextField
        label="Through date"
        type="date"
        value={value.to}
        slotProps={{ inputLabel: { shrink: true } }}
        onChange={(event) => onChange({ ...value, to: event.target.value })}
      />
    </>
  );
}

export function StatusChip({ value }: { value: string }) {
  const color = ["active", "approved", "consumed", "completed"].includes(value)
    ? "success"
    : value.startsWith("pending") || value === "partially_consumed"
      ? "warning"
      : value === "rejected"
        ? "error"
        : "default";
  return (
    <Chip
      size="small"
      label={workLabel(value)}
      color={color}
      variant="outlined"
    />
  );
}

function pickerLabel(item: PickerRecord) {
  return (
    item.invoiceNumber ??
    item.companyName ??
    item.title ??
    (item.sku ? `${item.name} · ${item.sku}` : item.name) ??
    item.id
  );
}

export function OperationsPicker({
  path,
  label,
  value,
  params,
  onChange,
  required,
}: {
  path: string;
  label: string;
  value: PickerRecord | null;
  params?: ListParams;
  onChange: (item: PickerRecord | null) => void;
  required?: boolean;
}) {
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);
  const results = useQuery({
    queryKey: ["operations", path, "picker", params, search],
    enabled: open,
    queryFn: ({ signal }) =>
      workList<PickerRecord>(path, { ...params, search, limit: 20 }, signal),
  });
  return (
    <Autocomplete<PickerRecord>
      value={value}
      options={results.data?.data ?? []}
      getOptionLabel={pickerLabel}
      getOptionKey={(item) => item.id}
      isOptionEqualToValue={(a, b) => a.id === b.id}
      onOpen={() => setOpen(true)}
      onClose={() => {
        setOpen(false);
        setSearch("");
      }}
      onInputChange={(_event, text, reason) => {
        if (reason === "input" || reason === "clear")
          setSearch(text.trim().slice(0, 100));
      }}
      onChange={(_event, item) => onChange(item)}
      loading={results.isFetching}
      filterOptions={(items) => items}
      noOptionsText={
        results.error ? apiError(results.error) : "No matching records"
      }
      renderInput={(input) => (
        <TextField
          {...input}
          label={label}
          required={required}
          helperText={
            value?.availableQuantity !== undefined
              ? `Current availability: ${value.availableQuantity} ${value.unit ?? ""}`
              : undefined
          }
        />
      )}
    />
  );
}

export function OperationsTable<Row extends { id: string }>({
  label,
  path,
  columns,
  searchLabel,
  statusOptions,
  params = {},
  extraFilters,
  initialSort = "createdAt",
  initialOrder = "desc",
  queryGroup = "operations",
}: {
  label: string;
  path: string;
  columns: GridColDef<Row>[];
  searchLabel?: string;
  statusOptions?: readonly string[];
  params?: ListParams;
  extraFilters?: ReactNode;
  initialSort?: string;
  initialOrder?: "asc" | "desc";
  queryGroup?: "finance" | "operations";
}) {
  const filters = useListFilters(
    initialSort,
    initialOrder,
    JSON.stringify(params),
  );
  const { status, search, ...list } = filters.params;
  const query = {
    ...list,
    ...(searchLabel && { search }),
    ...(statusOptions && { status }),
    ...params,
  };
  const data = useQuery({
    queryKey: [queryGroup, path, query],
    queryFn: ({ signal }) => workList<Row>(path, query, signal),
    placeholderData: keepPreviousData,
  });
  return (
    <Paper variant="outlined" sx={{ minWidth: 0 }}>
      {(searchLabel || statusOptions || extraFilters) && (
        <div className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-4">
          {searchLabel && (
            <SearchField
              search={filters.search}
              onChange={filters.setSearch}
              placeholder={searchLabel}
            />
          )}
          {statusOptions && (
            <SelectFilter
              label="Status"
              value={filters.status}
              options={statusOptions}
              onChange={filters.changeStatus}
            />
          )}
          {extraFilters}
        </div>
      )}
      {data.error && (
        <Alert
          severity="error"
          sx={{ m: 2 }}
          action={<Button onClick={() => void data.refetch()}>Retry</Button>}
        >
          {apiError(data.error)}
        </Alert>
      )}
      <Box
        sx={{
          minHeight: 240,
          maxHeight: 675,
          display: "flex",
          flexDirection: "column",
        }}
      >
        <DataGrid
          aria-label={label}
          columns={columns}
          loading={data.isFetching}
          rows={data.isPlaceholderData ? [] : (data.data?.data ?? [])}
          rowCount={data.data?.pagination.total ?? 0}
          localeText={{ noRowsLabel: "No matching records." }}
          {...filters.gridProps}
        />
      </Box>
    </Paper>
  );
}

export function OpsRowActions({ children }: { children: ReactNode }) {
  return (
    <Stack
      direction="row"
      spacing={0.5}
      sx={{ alignItems: "center", height: "100%" }}
    >
      {children}
    </Stack>
  );
}

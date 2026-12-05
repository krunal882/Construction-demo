import { InputAdornment, TextField } from "@mui/material";
import { Search } from "lucide-react";
import { useId } from "react";

export function SearchField({
  search,
  onChange,
  placeholder,
}: {
  search: string;
  onChange: (value: string) => void;
  placeholder: string;
}) {
  const id = useId();
  return (
    <TextField
      id={id}
      label="Search"
      type="search"
      value={search}
      placeholder={placeholder}
      onChange={(event) => onChange(event.target.value)}
      slotProps={{
        htmlInput: { maxLength: 100 },
        input: {
          startAdornment: (
            <InputAdornment position="start">
              <Search size={16} aria-hidden />
            </InputAdornment>
          ),
        },
      }}
    />
  );
}

export function StatusFilter({
  status,
  onChange,
}: {
  status: string;
  onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <TextField
      id={id}
      select
      label="Status"
      value={status}
      onChange={(event) => onChange(event.target.value)}
      slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}
    >
      <option value="">All statuses</option>
      <option value="active">Active</option>
      <option value="inactive">Inactive</option>
    </TextField>
  );
}

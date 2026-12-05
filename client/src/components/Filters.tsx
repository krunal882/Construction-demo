import { Search } from "lucide-react";
import { useId, type SelectHTMLAttributes } from "react";

export function SelectField({
  label,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement> & { label: string }) {
  const id = useId();
  return (
    <div className="label">
      <label htmlFor={id}>{label}</label>
      <select {...props} id={id} className="field" />
    </div>
  );
}

export function SearchField({
  search,
  onChange,
  placeholder,
}: {
  search: string;
  onChange: (value: string) => void;
  placeholder: string;
}) {
  return (
    <label className="label">
      Search
      <span className="relative">
        <Search
          size={16}
          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500"
        />
        <input
          className="field pl-9"
          type="search"
          maxLength={100}
          placeholder={placeholder}
          value={search}
          onChange={(event) => onChange(event.target.value)}
        />
      </span>
    </label>
  );
}

export function StatusFilter({
  status,
  onChange,
}: {
  status: string;
  onChange: (value: string) => void;
}) {
  return (
    <SelectField
      label="Status"
      value={status}
      onChange={(event) => onChange(event.target.value)}
    >
      <option value="">All statuses</option>
      <option value="active">Active</option>
      <option value="inactive">Inactive</option>
    </SelectField>
  );
}

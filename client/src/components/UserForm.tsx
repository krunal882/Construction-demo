import { Alert, Button, Stack, TextField } from "@mui/material";
import { zodResolver } from "@hookform/resolvers/zod";
import { useId } from "react";
import { Controller, useForm } from "react-hook-form";
import { z } from "zod";
import { roles, type Role, type User } from "../types/api";
import { OrganizationPicker } from "./OrganizationPicker";

const password = z
  .string()
  .min(12, "Use at least 12 characters")
  .regex(/[a-z]/, "Include a lowercase letter")
  .regex(/[A-Z]/, "Include an uppercase letter")
  .regex(/\d/, "Include a number")
  .refine(
    (value) => new TextEncoder().encode(value).length <= 72,
    "Password must be at most 72 UTF-8 bytes",
  );

const organizationOption = z.object({
  _id: z.string().regex(/^[a-f\d]{24}$/i),
  name: z.string(),
});
const fields = [
  { name: "name", label: "Name" },
  { name: "email", label: "Email", type: "email" },
  { name: "password", label: "Password", type: "password" },
  { name: "phone", label: "Phone", type: "tel" },
] as const;

export type UserDetails = Pick<User, "name" | "email" | "phone"> & {
  role?: Role;
  password?: string;
  organizationId?: string;
};

export function UserForm({
  editing,
  assignableRoles,
  showRole,
  requireOrganization,
  busy,
  error,
  onSave,
  onCancel,
}: {
  editing?: User;
  assignableRoles: Role[];
  showRole: boolean;
  requireOrganization: boolean;
  busy: boolean;
  error?: string;
  onSave: (fields: UserDetails) => void;
  onCancel: () => void;
}) {
  const roleId = useId();
  const schema = z.object({
    name: z.string().trim().min(1, "Enter a name").max(120),
    email: z.string().trim().max(254).pipe(z.email("Enter a valid email")),
    phone: z.string().trim().max(40),
    password: editing ? z.undefined().optional() : password,
    role: showRole
      ? z
          .enum(rolesKeys)
          .refine(
            (role) => assignableRoles.includes(role),
            "Select an allowed role",
          )
      : z.undefined().optional(),
    organization: requireOrganization
      ? organizationOption
          .nullable()
          .refine((value) => value !== null, "Select an active organization")
      : z.undefined().optional(),
  });
  const { control, handleSubmit } = useForm<z.input<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: editing?.name ?? "",
      email: editing?.email ?? "",
      phone: editing?.phone ?? "",
      ...(!editing && { password: "" }),
      ...(showRole && { role: editing?.role }),
      ...(requireOrganization && { organization: null }),
    },
  });

  return (
    <Stack
      component="form"
      noValidate
      spacing={2}
      onSubmit={handleSubmit(({ organization, ...values }) =>
        onSave({
          name: values.name,
          email: values.email,
          phone: values.phone,
          ...(values.role && { role: values.role }),
          ...(values.password && { password: values.password }),
          ...(organization && { organizationId: organization._id }),
        }),
      )}
    >
      {fields
        .filter(({ name }) => name !== "password" || !editing)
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
                required={name !== "phone"}
                autoComplete={name === "password" ? "new-password" : undefined}
                disabled={busy}
                error={Boolean(fieldState.error)}
                helperText={
                  fieldState.error?.message ??
                  (name === "password"
                    ? "Use at least 12 characters with an uppercase letter, a lowercase letter and a number."
                    : undefined)
                }
              />
            )}
          />
        ))}
      {showRole && (
        <Controller
          name="role"
          control={control}
          render={({ field: { ref, value, ...field }, fieldState }) => (
            <TextField
              {...field}
              inputRef={ref}
              select
              required
              id={roleId}
              label="Role"
              value={value ?? ""}
              disabled={busy}
              error={Boolean(fieldState.error)}
              helperText={fieldState.error && "Select an allowed role"}
              slotProps={{
                select: { native: true },
                inputLabel: { shrink: true },
              }}
            >
              <option value="" disabled>
                Select a role
              </option>
              {assignableRoles.map((role) => (
                <option key={role} value={role}>
                  {roles[role]}
                </option>
              ))}
            </TextField>
          )}
        />
      )}
      {requireOrganization && (
        <Controller
          name="organization"
          control={control}
          render={({ field, fieldState }) => (
            <OrganizationPicker
              activeOnly
              value={field.value ?? null}
              onChange={field.onChange}
              onBlur={field.onBlur}
              inputRef={field.ref}
              error={fieldState.error?.message}
            />
          )}
        />
      )}
      {error && <Alert severity="error">{error}</Alert>}
      <Stack direction="row" spacing={1} sx={{ justifyContent: "flex-end" }}>
        <Button onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
        <Button type="submit" variant="contained" loading={busy}>
          Save user
        </Button>
      </Stack>
    </Stack>
  );
}

const rolesKeys = Object.keys(roles) as Role[];

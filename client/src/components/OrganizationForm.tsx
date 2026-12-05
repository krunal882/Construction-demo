import { Alert, Button, Stack, TextField } from "@mui/material";
import { zodResolver } from "@hookform/resolvers/zod";
import { Controller, useForm } from "react-hook-form";
import { z } from "zod";
import type { Organization } from "../types/api";

const details = {
  name: z.string().trim().min(1, "Enter an organization name").max(120),
  email: z.string().trim().max(254).pipe(z.email("Enter a valid email")),
  phone: z.string().trim().min(1, "Enter a phone number").max(40),
  address: z.string().trim().min(1, "Enter an address").max(250),
};

const slug = z
  .string()
  .trim()
  .toLowerCase()
  .max(80)
  .regex(
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    "Use letters and numbers separated by single hyphens",
  );

const fields = [
  { name: "name", label: "Name" },
  { name: "slug", label: "Slug" },
  { name: "email", label: "Email", type: "email" },
  { name: "phone", label: "Phone", type: "tel" },
  { name: "address", label: "Address" },
] as const;

export type OrganizationDetails = Pick<
  Organization,
  "name" | "email" | "phone" | "address"
> & { slug?: string };

export function OrganizationForm({
  organization,
  allowSlug,
  busy,
  error,
  saved,
  onCancel,
  onSave,
}: {
  organization?: Organization;
  allowSlug: boolean;
  busy: boolean;
  error?: string;
  saved?: boolean;
  onCancel?: () => void;
  onSave: (fields: OrganizationDetails) => void;
}) {
  const schema = z.object({
    ...details,
    slug: allowSlug ? slug : z.undefined().optional(),
  });
  const { control, handleSubmit } = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: organization?.name ?? "",
      email: organization?.email ?? "",
      phone: organization?.phone ?? "",
      address: organization?.address ?? "",
      ...(allowSlug && { slug: organization?.slug ?? "" }),
    },
  });

  return (
    <Stack
      component="form"
      noValidate
      spacing={2}
      onSubmit={handleSubmit(onSave)}
    >
      {fields
        .filter(({ name }) => name !== "slug" || allowSlug)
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
                required
                multiline={name === "address"}
                minRows={name === "address" ? 2 : undefined}
                error={Boolean(fieldState.error)}
                helperText={fieldState.error?.message}
                disabled={busy}
              />
            )}
          />
        ))}
      {error && <Alert severity="error">{error}</Alert>}
      {saved && (
        <Alert severity="success" role="status">
          Organization settings saved.
        </Alert>
      )}
      <Stack
        direction="row"
        spacing={1}
        sx={{ justifyContent: onCancel ? "flex-end" : "flex-start" }}
      >
        {onCancel && (
          <Button onClick={onCancel} disabled={busy}>
            Cancel
          </Button>
        )}
        <Button type="submit" variant="contained" loading={busy}>
          {allowSlug ? "Save organization" : "Save settings"}
        </Button>
      </Stack>
    </Stack>
  );
}

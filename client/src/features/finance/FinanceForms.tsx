import { zodResolver } from "@hookform/resolvers/zod";
import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import {
  useMutation,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import { useRef } from "react";
import { Controller, useForm } from "react-hook-form";
import { z } from "zod";
import { apiError } from "../../api/client";
import { saveWork } from "../../api/project-work";
import type { Invoice } from "../../types/operations";
import { manualCategories, paymentMethods } from "../../types/finance";
import { budgetText, workLabel } from "../../types/work";
import { parsePaise, positiveRupees } from "../../utils/money";
import { ProjectPicker, type ProjectOption } from "../projects/ProjectPicker";

const amountFields = {
  amount: positiveRupees,
  date: z.iso.date("Enter a valid date"),
  referenceNumber: z.string().trim().max(100),
};
const expenseForm = z.object({
  ...amountFields,
  project: z
    .object({ id: z.string(), name: z.string() })
    .nullable()
    .refine((value) => Boolean(value), "Choose a project"),
  category: z.enum(manualCategories),
  description: z
    .string()
    .trim()
    .min(5, "Enter at least five characters")
    .max(1000),
});
const paymentForm = z.object({
  ...amountFields,
  paymentMethod: z.enum(paymentMethods),
  notes: z.string().trim().max(1000),
});
const today = () => new Date().toISOString().slice(0, 10);

export async function refreshFinancialQueries(client: QueryClient) {
  await Promise.all([
    client.invalidateQueries({ queryKey: ["finance"] }),
    client.invalidateQueries({ queryKey: ["dashboard"] }),
    client.invalidateQueries({ queryKey: ["operations", "invoice"] }),
    client.invalidateQueries({ queryKey: ["operations", "/invoices"] }),
    client.invalidateQueries({ queryKey: ["activity"] }),
  ]);
}

// Keep a retry key for an unchanged form and issue a new key when the payload changes.
function useSubmitKey() {
  const previous = useRef<{ payload: string; key: string }>(null);
  return (input: object) => {
    const payload = JSON.stringify(input);
    if (previous.current?.payload !== payload)
      previous.current = { payload, key: crypto.randomUUID() };
    return previous.current.key;
  };
}

export function ManualExpenseDialog({
  project,
  onClose,
}: {
  project?: ProjectOption;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const key = useSubmitKey();
  const form = useForm<z.infer<typeof expenseForm>>({
    resolver: zodResolver(expenseForm),
    defaultValues: {
      project: project ?? null,
      category: "site_operations",
      amount: "",
      date: today(),
      description: "",
      referenceNumber: "",
    },
  });
  const save = useMutation({
    mutationFn: (input: object) =>
      saveWork("post", "/expenses", { ...input, idempotencyKey: key(input) }),
    onSuccess: async () => {
      await refreshFinancialQueries(client);
      onClose();
    },
  });

  return (
    <Dialog
      open
      fullWidth
      maxWidth="sm"
      aria-labelledby="expense-title"
      onClose={save.isPending ? undefined : onClose}
    >
      <form
        noValidate
        onSubmit={form.handleSubmit(({ project, amount, date, ...values }) => {
          if (project && !save.isPending)
            save.mutate({
              ...values,
              projectId: project.id,
              expenseDate: date,
              amountPaise: parsePaise(amount),
            });
        })}
      >
        <DialogTitle id="expense-title">Add manual expense</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2}>
            {save.error && (
              <Alert severity="error">{apiError(save.error)}</Alert>
            )}
            {project ? (
              <Typography variant="body2">{project.name}</Typography>
            ) : (
              <Controller
                control={form.control}
                name="project"
                render={({ field, fieldState }) => (
                  <ProjectPicker
                    value={field.value}
                    onChange={field.onChange}
                    required
                    error={fieldState.error?.message}
                  />
                )}
              />
            )}
            <Controller
              control={form.control}
              name="category"
              render={({ field }) => (
                <TextField
                  select
                  label="Expense category"
                  {...field}
                  disabled={save.isPending}
                >
                  {manualCategories.map((category) => (
                    <MenuItem key={category} value={category}>
                      {workLabel(category)}
                    </MenuItem>
                  ))}
                </TextField>
              )}
            />
            {(
              [
                ["description", "Description"],
                ["amount", "Expense amount (INR)"],
                ["date", "Expense date"],
                ["referenceNumber", "Reference number"],
              ] as const
            ).map(([name, label]) => (
              <Controller
                key={name}
                control={form.control}
                name={name}
                render={({ field: { ref, ...field }, fieldState }) => (
                  <TextField
                    {...field}
                    inputRef={ref}
                    label={label}
                    type={name === "date" ? "date" : "text"}
                    required={name !== "referenceNumber"}
                    multiline={name === "description"}
                    disabled={save.isPending}
                    error={!!fieldState.error}
                    helperText={fieldState.error?.message}
                    slotProps={{
                      inputLabel:
                        name === "date" ? { shrink: true } : undefined,
                      htmlInput:
                        name === "amount"
                          ? { inputMode: "decimal" }
                          : undefined,
                    }}
                  />
                )}
              />
            ))}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button disabled={save.isPending} onClick={onClose}>
            Cancel
          </Button>
          <Button variant="contained" type="submit" loading={save.isPending}>
            Save expense
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}

export function RecordPaymentDialog({
  invoice,
  onClose,
}: {
  invoice: Invoice;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const key = useSubmitKey();
  const form = useForm<z.infer<typeof paymentForm>>({
    resolver: zodResolver(paymentForm),
    defaultValues: {
      amount: "",
      date: today(),
      paymentMethod: "bank_transfer",
      referenceNumber: "",
      notes: "",
    },
  });
  const save = useMutation({
    mutationFn: (input: object) =>
      saveWork("post", "/invoices/" + invoice.id + "/payments", {
        ...input,
        idempotencyKey: key(input),
      }),
    onSuccess: async () => {
      await refreshFinancialQueries(client);
      onClose();
    },
    onError: () =>
      client.invalidateQueries({
        queryKey: ["operations", "invoice", invoice.id],
      }),
  });

  return (
    <Dialog
      open
      fullWidth
      maxWidth="sm"
      aria-labelledby="payment-title"
      onClose={save.isPending ? undefined : onClose}
    >
      <form
        noValidate
        onSubmit={form.handleSubmit(({ amount, date, ...values }) => {
          const amountPaise = parsePaise(amount);
          if (
            amountPaise === undefined ||
            amountPaise > invoice.outstandingAmountPaise
          ) {
            form.setError("amount", {
              message: "Enter an amount within the remaining balance",
            });
          } else if (!save.isPending)
            save.mutate({ ...values, paymentDate: date, amountPaise });
        })}
      >
        <DialogTitle id="payment-title">Record payment</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2}>
            <Typography variant="subtitle2">{invoice.invoiceNumber}</Typography>
            <Typography variant="body2">
              Invoice amount {budgetText(invoice.approvedAmountPaise)}
            </Typography>
            <Typography variant="body2">
              Already paid {budgetText(invoice.paidAmountPaise)}
            </Typography>
            <Typography variant="body2">
              Remaining payable {budgetText(invoice.outstandingAmountPaise)}
            </Typography>
            {save.error && (
              <Alert severity="error">{apiError(save.error)}</Alert>
            )}
            <Controller
              control={form.control}
              name="paymentMethod"
              render={({ field }) => (
                <TextField
                  select
                  label="Payment method"
                  {...field}
                  disabled={save.isPending}
                >
                  {paymentMethods.map((method) => (
                    <MenuItem key={method} value={method}>
                      {workLabel(method)}
                    </MenuItem>
                  ))}
                </TextField>
              )}
            />
            {(
              [
                ["amount", "Payment amount (INR)"],
                ["date", "Payment date"],
                ["referenceNumber", "Payment reference"],
                ["notes", "Notes"],
              ] as const
            ).map(([name, label]) => (
              <Controller
                key={name}
                control={form.control}
                name={name}
                render={({ field: { ref, ...field }, fieldState }) => (
                  <TextField
                    {...field}
                    inputRef={ref}
                    label={label}
                    type={name === "date" ? "date" : "text"}
                    required={name === "date" || name === "amount"}
                    multiline={name === "notes"}
                    disabled={save.isPending}
                    error={!!fieldState.error}
                    helperText={fieldState.error?.message}
                    slotProps={{
                      inputLabel:
                        name === "date" ? { shrink: true } : undefined,
                      htmlInput:
                        name === "amount"
                          ? { inputMode: "decimal" }
                          : undefined,
                    }}
                  />
                )}
              />
            ))}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button disabled={save.isPending} onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="contained"
            type="submit"
            loading={save.isPending}
            disabled={invoice.outstandingAmountPaise < 1}
          >
            Save payment
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}

import {
  Alert,
  Button,
  Dialog,
  DialogContent,
  DialogTitle,
  Stack,
} from "@mui/material";
import { useId, useRef, type FormEvent, type ReactNode } from "react";

export function useOperationKey() {
  const submission = useRef<{ payload: string; key: string } | null>(null);
  return (input: object) => {
    const payload = JSON.stringify(input);
    if (submission.current?.payload !== payload)
      submission.current = { payload, key: crypto.randomUUID() };
    return submission.current.key;
  };
}

export function OperationDialog({
  title,
  action,
  pending,
  error,
  onClose,
  onSubmit,
  children,
}: {
  title: string;
  action: string;
  pending: boolean;
  error?: string;
  onClose: () => void;
  onSubmit: (fields: FormData) => void;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <Dialog
      open
      fullWidth
      maxWidth="sm"
      aria-labelledby={id}
      onClose={pending ? undefined : onClose}
    >
      <DialogTitle id={id}>{title}</DialogTitle>
      <DialogContent dividers>
        <Stack
          component="form"
          spacing={2}
          onSubmit={(event: FormEvent<HTMLFormElement>) => {
            event.preventDefault();
            onSubmit(new FormData(event.currentTarget));
          }}
        >
          {children}
          {error && <Alert severity="error">{error}</Alert>}
          <Stack
            direction="row"
            spacing={1}
            sx={{ justifyContent: "flex-end" }}
          >
            <Button onClick={onClose} disabled={pending}>
              Cancel
            </Button>
            <Button variant="contained" type="submit" loading={pending}>
              {action}
            </Button>
          </Stack>
        </Stack>
      </DialogContent>
    </Dialog>
  );
}

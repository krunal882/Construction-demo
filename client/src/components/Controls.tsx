import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  Typography,
} from "@mui/material";
import { useId, type ReactNode } from "react";

export function PageHeader({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <header className="mb-6 flex flex-wrap items-start justify-between gap-4">
      <div>
        <Typography component="h1" variant="h5" sx={{ fontWeight: 600 }}>
          {title}
        </Typography>
        {description && (
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
            {description}
          </Typography>
        )}
      </div>
      {action}
    </header>
  );
}

export function ConfirmDialog({
  name,
  active,
  busy,
  error,
  onConfirm,
  onClose,
}: {
  name: string;
  active: boolean;
  busy: boolean;
  error: string;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const titleId = useId();
  const descriptionId = useId();
  const action = active ? "Deactivate" : "Activate";
  return (
    <Dialog
      open
      fullWidth
      maxWidth="xs"
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onClose={busy ? undefined : onClose}
    >
      <DialogTitle id={titleId}>
        {action} {name}
      </DialogTitle>
      <DialogContent>
        <DialogContentText id={descriptionId}>
          {active
            ? "Deactivation blocks access immediately."
            : "Activation restores access for eligible accounts."}
        </DialogContentText>
        {error && (
          <Alert severity="error" sx={{ mt: 2 }}>
            {error}
          </Alert>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy} autoFocus>
          Cancel
        </Button>
        <Button
          variant="contained"
          color={active ? "error" : "primary"}
          onClick={onConfirm}
          loading={busy}
        >
          {action}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

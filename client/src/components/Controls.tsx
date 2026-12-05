import {
  useEffect,
  useRef,
  type ButtonHTMLAttributes,
  type ReactNode,
} from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import type { PaginationInfo } from "../types/api";

const buttonStyle = {
  primary: "bg-blue-700 text-white hover:bg-blue-800",
  secondary:
    "border border-slate-300 bg-white text-slate-700 hover:bg-slate-50",
  danger: "bg-red-700 text-white hover:bg-red-800",
};

export function Button({
  variant = "secondary",
  className = "",
  type = "button",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: keyof typeof buttonStyle;
}) {
  return (
    <button
      {...props}
      type={type}
      className={`inline-flex min-h-9 items-center justify-center gap-2 rounded-md px-3 py-2 text-sm font-semibold disabled:cursor-default disabled:opacity-50 ${buttonStyle[variant]} ${className}`}
    />
  );
}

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
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {description && (
          <p className="mt-1 text-sm text-slate-600">{description}</p>
        )}
      </div>
      {action}
    </header>
  );
}

export function StatusBadge({ active }: { active: boolean }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${active ? "bg-emerald-50 text-emerald-800" : "bg-slate-100 text-slate-700"}`}
    >
      <span
        className={`h-1.5 w-1.5 rounded-full ${active ? "bg-emerald-600" : "bg-slate-500"}`}
      />
      {active ? "Active" : "Inactive"}
    </span>
  );
}

export function Feedback({
  children,
  error = false,
}: {
  children: ReactNode;
  error?: boolean;
}) {
  return (
    <div
      role={error ? "alert" : "status"}
      className={`rounded-md px-3 py-3 text-sm ${error ? "bg-red-50 text-red-800" : "bg-slate-50 text-slate-700"}`}
    >
      {children}
    </div>
  );
}

export function Pagination({
  info,
  onPage,
}: {
  info: PaginationInfo;
  onPage: (page: number) => void;
}) {
  if (!info.total) return null;
  const first = (info.page - 1) * info.limit + 1;
  const last = Math.min(info.page * info.limit, info.total);
  return (
    <nav
      aria-label="Pagination"
      className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-4 py-3"
    >
      <p className="text-sm tabular-nums text-slate-600">
        Showing {first}–{last} of {info.total}
      </p>
      <div className="flex items-center gap-2">
        <Button
          aria-label="Previous page"
          disabled={info.page <= 1}
          onClick={() => onPage(info.page - 1)}
        >
          <ChevronLeft size={16} />
        </Button>
        <span className="text-sm tabular-nums">
          {info.page} / {info.totalPages}
        </span>
        <Button
          aria-label="Next page"
          disabled={info.page >= info.totalPages}
          onClick={() => onPage(info.page + 1)}
        >
          <ChevronRight size={16} />
        </Button>
      </div>
    </nav>
  );
}

export function Modal({
  title,
  onClose,
  busy = false,
  children,
}: {
  title: string;
  onClose: () => void;
  busy?: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-label={title}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg rounded-xl bg-white p-0 text-slate-900 shadow-lg backdrop:bg-slate-950/45"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
    >
      <header className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
        <h2 className="text-lg font-semibold">{title}</h2>
        <Button aria-label="Close dialog" disabled={busy} onClick={onClose}>
          <X size={16} />
        </Button>
      </header>
      <div className="p-5">{children}</div>
    </dialog>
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
  const action = active ? "Deactivate" : "Activate";
  return (
    <Modal title={`${action} ${name}`} busy={busy} onClose={onClose}>
      <div className="space-y-4">
        <p className="text-sm text-slate-700">
          {active
            ? "Deactivation blocks access immediately."
            : "Activation restores access for eligible accounts."}
        </p>
        {error && <Feedback error>{error}</Feedback>}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button
            variant={active ? "danger" : "primary"}
            disabled={busy}
            onClick={onConfirm}
          >
            {busy ? "Saving…" : action}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

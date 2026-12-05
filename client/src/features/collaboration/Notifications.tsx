import {
  Alert,
  Badge,
  Button,
  Divider,
  FormControlLabel,
  IconButton,
  LinearProgress,
  Paper,
  Popover,
  Stack,
  Switch,
  Typography,
} from "@mui/material";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { api, apiError, getData } from "../../api/client";
import { workList } from "../../api/project-work";
import { PageHeader } from "../../components/Controls";

type Notice = {
  id: string;
  title: string;
  message: string;
  createdAt: string;
  isRead: boolean;
  href?: string;
};

function useNotices(
  page: number,
  limit: number,
  unread = false,
  enabled = true,
) {
  return useQuery({
    queryKey: ["notifications", { page, limit, unread }],
    queryFn: ({ signal }) =>
      workList<Notice>(
        "/notifications",
        { page, limit, unread: unread ? "true" : undefined },
        signal,
      ),
    enabled,
  });
}

function useMarkRead() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id?: string) =>
      api.patch(
        id ? "/notifications/" + id + "/read" : "/notifications/read-all",
      ),
    onSuccess: () => client.invalidateQueries({ queryKey: ["notifications"] }),
  });
}

function NoticeRows({
  rows,
  onRead,
  onVisit,
  busy,
}: {
  rows: Notice[];
  onRead: (id: string) => void;
  onVisit?: () => void;
  busy: boolean;
}) {
  return (
    <Stack divider={<Divider />} spacing={1}>
      {rows.length === 0 && (
        <Typography variant="body2" color="text.secondary">
          No notifications to show.
        </Typography>
      )}
      {rows.map((row) => (
        <Stack
          key={row.id}
          sx={{
            bgcolor: row.isRead ? "transparent" : "action.hover",
            px: 1.5,
            py: 1,
            borderRadius: 1,
          }}
          spacing={0.5}
        >
          <Typography variant="subtitle2">
            {row.title}
            {row.isRead ? "" : " · Unread"}
          </Typography>
          <Typography variant="body2">{row.message}</Typography>
          <Typography variant="caption" color="text.secondary">
            {new Date(row.createdAt).toLocaleString()}
          </Typography>
          <Stack direction="row" spacing={1}>
            {row.href && (
              <Button
                size="small"
                component={Link}
                to={row.href}
                onClick={() => {
                  if (!row.isRead && !busy) onRead(row.id);
                  onVisit?.();
                }}
              >
                View resource
              </Button>
            )}
            {!row.isRead && (
              <Button
                size="small"
                disabled={busy}
                onClick={() => onRead(row.id)}
              >
                Mark as read
              </Button>
            )}
          </Stack>
        </Stack>
      ))}
    </Stack>
  );
}

export function NotificationBell() {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const count = useQuery({
    queryKey: ["notifications", "unread-count"],
    queryFn: ({ signal }) =>
      getData<{ count: number }>("/notifications/unread-count", signal),
  });
  const notices = useNotices(1, 5, false, !!anchor);
  const mark = useMarkRead();
  const unread = count.data?.count ?? 0;
  return (
    <>
      <IconButton
        aria-label={"Notifications, " + unread + " unread"}
        aria-expanded={!!anchor}
        onClick={(event) => setAnchor(event.currentTarget)}
        size="small"
      >
        <Badge badgeContent={unread} color="primary">
          <Bell size={20} />
        </Badge>
      </IconButton>
      <Popover
        open={!!anchor}
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
        transformOrigin={{ vertical: "top", horizontal: "right" }}
      >
        <Stack
          spacing={1.5}
          sx={{
            p: 2,
            width: { xs: 300, sm: 360 },
            maxWidth: "90vw",
            maxHeight: "75vh",
          }}
        >
          <Stack
            direction="row"
            sx={{ alignItems: "center", justifyContent: "space-between" }}
          >
            <Typography component="h2" variant="subtitle1">
              Notifications
            </Typography>
            <Button
              size="small"
              onClick={() => mark.mutate(undefined)}
              disabled={!unread || mark.isPending}
            >
              Mark all read
            </Button>
          </Stack>
          {(notices.error || mark.error) && (
            <Alert severity="error">
              {apiError(notices.error ?? mark.error)}
            </Alert>
          )}
          {notices.isPending && <LinearProgress />}
          {notices.data && (
            <NoticeRows
              rows={notices.data.data}
              onRead={(id) => mark.mutate(id)}
              busy={mark.isPending}
              onVisit={() => setAnchor(null)}
            />
          )}
          <Button
            component={Link}
            to="/notifications"
            onClick={() => setAnchor(null)}
          >
            View all
          </Button>
        </Stack>
      </Popover>
    </>
  );
}

export function NotificationsPage() {
  const [page, setPage] = useState(1);
  const [unread, setUnread] = useState(false);
  const notices = useNotices(page, 10, unread);
  const mark = useMarkRead();
  return (
    <Stack spacing={2}>
      <PageHeader
        title="Notifications"
        description="Assignments, deadlines and project updates"
        action={
          <Button
            onClick={() => mark.mutate(undefined)}
            disabled={mark.isPending}
          >
            Mark all read
          </Button>
        }
      />
      <FormControlLabel
        control={
          <Switch
            checked={unread}
            onChange={(event) => {
              setUnread(event.target.checked);
              setPage(1);
            }}
          />
        }
        label="Unread only"
      />
      {(notices.error || mark.error) && (
        <Alert severity="error">{apiError(notices.error ?? mark.error)}</Alert>
      )}
      {notices.isFetching && <LinearProgress />}
      {notices.data && (
        <Paper variant="outlined" sx={{ p: 1.5 }}>
          <NoticeRows
            rows={notices.data.data}
            onRead={(id) => mark.mutate(id)}
            busy={mark.isPending}
          />
        </Paper>
      )}
      <Stack direction="row" spacing={1}>
        <Button disabled={page === 1} onClick={() => setPage(page - 1)}>
          Previous
        </Button>
        <Button
          disabled={page >= (notices.data?.pagination.totalPages ?? 0)}
          onClick={() => setPage(page + 1)}
        >
          Next
        </Button>
      </Stack>
    </Stack>
  );
}

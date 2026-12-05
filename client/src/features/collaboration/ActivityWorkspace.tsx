import { Alert, Stack, TextField } from "@mui/material";
import { DataGrid, type GridColDef } from "@mui/x-data-grid";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { apiError } from "../../api/client";
import { workList } from "../../api/project-work";
import { PageHeader } from "../../components/Controls";
import { ProjectPicker, type ProjectOption } from "../projects/ProjectPicker";

type Row = {
  id: string;
  actorName: string;
  action: string;
  resourceType: string;
  projectName?: string;
  description: string;
  createdAt: string;
};
const columns: GridColDef<Row>[] = [
  {
    field: "createdAt",
    headerName: "Time",
    width: 180,
    valueFormatter: (value: string) => new Date(value).toLocaleString(),
  },
  { field: "actorName", headerName: "Actor", minWidth: 145, flex: 1 },
  {
    field: "action",
    headerName: "Action",
    minWidth: 175,
    flex: 1,
    valueFormatter: (value: string) =>
      value.replaceAll("_", " ").replace(".", " · "),
  },
  { field: "projectName", headerName: "Project", minWidth: 150, flex: 1 },
  { field: "description", headerName: "Description", minWidth: 170, flex: 1 },
];
export function ActivityWorkspace({ projectId }: { projectId?: string }) {
  const [project, setProject] = useState<ProjectOption | null>(null);
  const [action, setAction] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(0);
  const validAction = !action || /^[a-z_.]+$/.test(action);
  const params = {
    projectId: projectId ?? project?.id,
    action: validAction && action ? action : undefined,
    from: from || undefined,
    to: to || undefined,
    page: page + 1,
    limit: 10,
  };
  const activity = useQuery({
    queryKey: ["activity", params],
    queryFn: ({ signal }) => workList<Row>("/activity-logs", params, signal),
    placeholderData: (previous) => previous,
  });
  return (
    <Stack spacing={2}>
      {!projectId && (
        <PageHeader
          title="Activity"
          description="Recorded actions across projects and administration"
        />
      )}
      <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5}>
        {!projectId && (
          <ProjectPicker
            value={project}
            onChange={(value) => {
              setProject(value);
              setPage(0);
            }}
          />
        )}
        <TextField
          label="Action"
          placeholder="task.created"
          value={action}
          error={!validAction}
          onChange={(event) => {
            setAction(event.target.value);
            setPage(0);
          }}
        />
        <TextField
          type="date"
          label="From"
          value={from}
          slotProps={{ inputLabel: { shrink: true } }}
          onChange={(event) => {
            setFrom(event.target.value);
            setPage(0);
          }}
        />
        <TextField
          type="date"
          label="To"
          value={to}
          slotProps={{ inputLabel: { shrink: true } }}
          onChange={(event) => {
            setTo(event.target.value);
            setPage(0);
          }}
        />
      </Stack>
      {activity.error && (
        <Alert severity="error">{apiError(activity.error)}</Alert>
      )}
      <DataGrid
        autoHeight
        disableRowSelectionOnClick
        disableColumnSorting
        rows={activity.error ? [] : (activity.data?.data ?? [])}
        columns={columns}
        rowCount={activity.data?.pagination.total ?? 0}
        paginationMode="server"
        paginationModel={{ page, pageSize: 10 }}
        pageSizeOptions={[10]}
        onPaginationModelChange={(model) => setPage(model.page)}
        loading={activity.isFetching}
      />
    </Stack>
  );
}

import {
  Alert,
  Box,
  Button,
  Chip,
  LinearProgress,
  Paper,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { DataGrid, type GridColDef } from "@mui/x-data-grid";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { apiError } from "../../api/client";
import { getProjects } from "../../api/project-work";
import { PageHeader } from "../../components/Controls";
import { SearchField } from "../../components/Filters";
import {
  OrganizationPicker,
  type OrganizationOption,
} from "../../components/OrganizationPicker";
import { useAuth } from "../../context/AuthContext";
import { useListFilters } from "../../hooks/useListFilters";
import {
  budgetText,
  projectStatuses,
  workDate,
  workLabel,
  type Project,
} from "../../types/work";
import { ProjectForm } from "./ProjectForm";

const date = (value: string | undefined) => (value ? workDate(value) : "");

export function ProjectsPage() {
  const { user } = useAuth();
  const filters = useListFilters();
  const [organization, setOrganization] = useState<OrganizationOption | null>(
    null,
  );
  const [editor, setEditor] = useState<Project | "new" | null>(null);
  const global = user?.role === "super_admin";
  const admin = user?.role === "organization_admin";
  const manage = admin || user?.role === "project_manager";
  const contractor = user?.role === "contractor";
  const budget = global || manage;
  const params = {
    ...filters.params,
    organizationId: global ? organization?._id : undefined,
  };
  const projects = useQuery({
    queryKey: ["projects", "list", params],
    queryFn: ({ signal }) => getProjects(params, signal),
    placeholderData: keepPreviousData,
  });

  const columns: GridColDef<Project>[] = [
    {
      field: "name",
      headerName: "Project",
      flex: 1,
      minWidth: 200,
      renderCell: ({ row, tabIndex }) => (
        <Button component={Link} to={`/projects/${row.id}`} tabIndex={tabIndex}>
          {row.name}
        </Button>
      ),
    },
    { field: "location", headerName: "Location", flex: 1, minWidth: 155 },
    {
      field: "status",
      headerName: "Status",
      width: 125,
      renderCell: ({ row }) => (
        <Chip size="small" variant="outlined" label={workLabel(row.status)} />
      ),
    },
    {
      field: "startDate",
      headerName: "Start date",
      width: 115,
      valueFormatter: date,
    },
    {
      field: "expectedCompletionDate",
      headerName: "Expected completion",
      width: 160,
      valueFormatter: date,
    },
  ];
  if (global)
    columns.splice(1, 0, {
      field: "organizationName",
      headerName: "Organization",
      width: 190,
      sortable: false,
    });
  if (!contractor) {
    columns.push({
      field: "projectManagers",
      headerName: "Project managers",
      width: 170,
      sortable: false,
      valueFormatter: (value?: string[]) => value?.join(", ") || "—",
    });
    if (budget)
      columns.push({
        field: "budget",
        headerName: "Budget",
        width: 145,
        valueFormatter: (value?: number) =>
          value === undefined ? "—" : budgetText(value),
      });
    columns.push({
      field: "progress",
      headerName: "Progress",
      width: 110,
      sortable: false,
      renderCell: ({ row }) => (
        <Stack sx={{ height: "100%", justifyContent: "center" }} spacing={0.5}>
          <Typography variant="caption">{row.progress ?? 0}%</Typography>
          <LinearProgress
            variant="determinate"
            value={row.progress ?? 0}
            aria-label={`Progress for ${row.name}`}
          />
        </Stack>
      ),
    });
  }
  if (manage)
    columns.push({
      field: "actions",
      headerName: "Actions",
      width: 90,
      sortable: false,
      renderCell: ({ row, tabIndex }) => (
        <Button
          tabIndex={tabIndex}
          onClick={() => setEditor(row)}
          aria-label={`Edit ${row.name}`}
        >
          Edit
        </Button>
      ),
    });

  return (
    <>
      <PageHeader
        title="Projects"
        description="Track construction progress, planning and project teams."
        action={
          admin && (
            <Button
              variant="contained"
              startIcon={<Plus size={16} />}
              onClick={() => setEditor("new")}
            >
              Add project
            </Button>
          )
        }
      />
      <Paper variant="outlined" sx={{ minWidth: 0 }}>
        <div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3">
          <SearchField
            search={filters.search}
            onChange={filters.setSearch}
            placeholder="Name or location"
          />
          <TextField
            id="project-status-filter"
            label="Status"
            select
            value={filters.status}
            onChange={(event) => filters.changeStatus(event.target.value)}
            slotProps={{
              select: { native: true },
              inputLabel: { shrink: true },
            }}
          >
            <option value="">All statuses</option>
            {projectStatuses.map((status) => (
              <option key={status} value={status}>
                {workLabel(status)}
              </option>
            ))}
          </TextField>
          {global && (
            <OrganizationPicker
              value={organization}
              onChange={(value) => {
                setOrganization(value);
                filters.resetPage();
              }}
            />
          )}
        </div>
        {projects.isError && (
          <Alert
            severity="error"
            sx={{ m: 2 }}
            action={
              <Button onClick={() => void projects.refetch()}>Retry</Button>
            }
          >
            {apiError(projects.error)}
          </Alert>
        )}
        <Box
          sx={{
            minHeight: 245,
            maxHeight: 680,
            display: "flex",
            flexDirection: "column",
          }}
        >
          <DataGrid
            aria-label="Projects"
            columns={columns}
            loading={projects.isFetching}
            rows={projects.isPlaceholderData ? [] : (projects.data?.data ?? [])}
            rowCount={projects.data?.pagination.total ?? 0}
            localeText={{ noRowsLabel: "No projects found." }}
            {...filters.gridProps}
          />
        </Box>
      </Paper>
      {editor && (
        <ProjectForm
          project={editor === "new" ? undefined : editor}
          canSetBudget={admin}
          onClose={() => setEditor(null)}
        />
      )}
    </>
  );
}

import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogContent,
  DialogTitle,
  LinearProgress,
  Paper,
  Stack,
  Typography,
} from "@mui/material";
import { DataGrid, type GridColDef } from "@mui/x-data-grid";
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useState } from "react";
import { api, apiError, getData } from "../api/client";
import { ConfirmDialog, PageHeader } from "../components/Controls";
import { SearchField, StatusFilter } from "../components/Filters";
import {
  OrganizationForm,
  type OrganizationDetails,
} from "../components/OrganizationForm";
import { useAuth } from "../context/AuthContext";
import { useListFilters } from "../hooks/useListFilters";
import type { Organization, Paged, Success } from "../types/api";

const organizationRowId = (organization: Organization) => organization._id;

const organizationColumns: GridColDef<Organization>[] = [
  {
    field: "name",
    headerName: "Organization",
    flex: 1,
    minWidth: 190,
    renderCell: ({ row }) => (
      <Stack sx={{ justifyContent: "center", height: "100%" }}>
        <Typography variant="body2" sx={{ fontWeight: 600 }}>
          {row.name}
        </Typography>
        <Typography variant="caption" color="text.secondary">
          {row.slug}
        </Typography>
      </Stack>
    ),
  },
  {
    field: "email",
    headerName: "Contact",
    flex: 1,
    minWidth: 215,
    sortable: false,
    renderCell: ({ row }) => (
      <Stack sx={{ justifyContent: "center", height: "100%" }}>
        <Typography variant="body2">{row.email}</Typography>
        <Typography variant="caption" color="text.secondary">
          {row.phone}
        </Typography>
      </Stack>
    ),
  },
  {
    field: "isActive",
    headerName: "Status",
    width: 110,
    sortable: false,
    renderCell: ({ row }) => (
      <Chip
        size="small"
        color={row.isActive ? "success" : "default"}
        variant={row.isActive ? "outlined" : "filled"}
        label={row.isActive ? "Active" : "Inactive"}
      />
    ),
  },
];

export function OrganizationsPage() {
  const filters = useListFilters();
  const queryClient = useQueryClient();
  const [editor, setEditor] = useState<Organization | "new" | null>(null);
  const [statusTarget, setStatusTarget] = useState<Organization | null>(null);
  const list = useQuery({
    queryKey: ["organizations", "list", filters.params],
    queryFn: async ({ signal }) =>
      (
        await api.get<Paged<Organization>>("/organizations", {
          params: filters.params,
          signal,
        })
      ).data,
    placeholderData: keepPreviousData,
  });

  const save = useMutation({
    mutationFn: ({
      id,
      fields,
    }: {
      id?: string;
      fields: OrganizationDetails;
    }) =>
      id
        ? api.patch(`/organizations/${id}`, fields)
        : api.post("/organizations", fields),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["organizations"] }),
        queryClient.invalidateQueries({ queryKey: ["users"] }),
      ]);
      setEditor(null);
    },
  });
  const changeStatus = useMutation({
    mutationFn: (organization: Organization) =>
      api.patch(`/organizations/${organization._id}/status`, {
        isActive: !organization.isActive,
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["organizations"] });
      setStatusTarget(null);
    },
  });

  const columns: GridColDef<Organization>[] = [
    ...organizationColumns,
    {
      field: "actions",
      headerName: "Actions",
      width: 180,
      sortable: false,
      align: "right",
      headerAlign: "right",
      renderCell: ({ row, tabIndex }) => (
        <Stack
          direction="row"
          spacing={0.5}
          sx={{
            alignItems: "center",
            justifyContent: "flex-end",
            height: "100%",
          }}
        >
          <Button
            tabIndex={tabIndex}
            aria-label={`Edit ${row.name}`}
            onClick={() => {
              save.reset();
              setEditor(row);
            }}
          >
            Edit
          </Button>
          <Button
            tabIndex={tabIndex}
            aria-label={`${row.isActive ? "Deactivate" : "Activate"} ${row.name}`}
            onClick={() => {
              changeStatus.reset();
              setStatusTarget(row);
            }}
          >
            {row.isActive ? "Deactivate" : "Activate"}
          </Button>
        </Stack>
      ),
    },
  ];

  const organization = editor && editor !== "new" ? editor : undefined;

  return (
    <>
      <PageHeader
        title="Organizations"
        description="Manage construction companies and their access."
        action={
          <Button
            variant="contained"
            startIcon={<Plus size={16} />}
            onClick={() => {
              save.reset();
              setEditor("new");
            }}
          >
            Add organization
          </Button>
        }
      />
      <Paper component="section" variant="outlined" sx={{ minWidth: 0 }}>
        <div className="grid gap-3 p-4 sm:grid-cols-[minmax(0,20rem)_11rem]">
          <SearchField
            search={filters.search}
            onChange={filters.setSearch}
            placeholder="Name, slug or email"
          />
          <StatusFilter
            status={filters.status}
            onChange={filters.changeStatus}
          />
        </div>
        {list.isError && (
          <Alert
            severity="error"
            sx={{ mx: 2, mb: 2 }}
            action={
              <Button color="inherit" onClick={() => void list.refetch()}>
                Try again
              </Button>
            }
          >
            {apiError(list.error)}
          </Alert>
        )}
        <Box
          sx={{
            display: "flex",
            flexDirection: "column",
            minHeight: 225,
            maxHeight: 680,
          }}
        >
          <DataGrid
            aria-label="Organizations"
            getRowId={organizationRowId}
            columns={columns}
            rows={list.isPlaceholderData ? [] : (list.data?.data ?? [])}
            rowCount={list.data?.pagination.total ?? -1}
            loading={list.isFetching}
            localeText={{ noRowsLabel: "No organizations found." }}
            {...filters.gridProps}
          />
        </Box>
      </Paper>
      {editor && (
        <Dialog
          open
          fullWidth
          maxWidth="sm"
          aria-labelledby="organization-dialog-title"
          onClose={save.isPending ? undefined : () => setEditor(null)}
        >
          <DialogTitle id="organization-dialog-title">
            {organization ? "Edit organization" : "Add organization"}
          </DialogTitle>
          <DialogContent dividers>
            <OrganizationForm
              organization={organization}
              allowSlug
              busy={save.isPending}
              error={save.error ? apiError(save.error) : undefined}
              onCancel={() => setEditor(null)}
              onSave={(fields) =>
                save.mutate({ id: organization?._id, fields })
              }
            />
          </DialogContent>
        </Dialog>
      )}
      {statusTarget && (
        <ConfirmDialog
          name={statusTarget.name}
          active={statusTarget.isActive}
          busy={changeStatus.isPending}
          error={changeStatus.error ? apiError(changeStatus.error) : ""}
          onConfirm={() => changeStatus.mutate(statusTarget)}
          onClose={() => setStatusTarget(null)}
        />
      )}
    </>
  );
}

export function OrganizationSettingsPage() {
  const { user, updateUser } = useAuth();
  const queryClient = useQueryClient();
  const id = user?.organizationId;
  const settings = useQuery({
    queryKey: ["organizations", id],
    queryFn: ({ signal }) =>
      getData<Organization>(`/organizations/${id}`, signal),
    enabled: Boolean(id),
  });
  const save = useMutation({
    mutationFn: async (fields: OrganizationDetails) =>
      (await api.patch<Success<Organization>>(`/organizations/${id}`, fields))
        .data.data,
    onSuccess: (organization) => {
      void queryClient.invalidateQueries({ queryKey: ["organizations", id] });
      if (user) updateUser({ ...user, organizationName: organization.name });
    },
  });

  return (
    <>
      <PageHeader
        title="Organization settings"
        description="Update your organization’s contact details."
      />
      <Paper
        component="section"
        variant="outlined"
        sx={{ maxWidth: 576, p: 2.5 }}
      >
        {settings.isError ? (
          <Alert
            severity="error"
            action={
              <Button color="inherit" onClick={() => void settings.refetch()}>
                Try again
              </Button>
            }
          >
            {apiError(settings.error)}
          </Alert>
        ) : settings.data ? (
          <>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
              Organization slug <strong>{settings.data.slug}</strong>
            </Typography>
            <OrganizationForm
              organization={settings.data}
              allowSlug={false}
              busy={save.isPending}
              error={save.error ? apiError(save.error) : undefined}
              saved={save.isSuccess}
              onSave={(fields) => save.mutate(fields)}
            />
          </>
        ) : (
          <LinearProgress aria-label="Loading organization settings" />
        )}
      </Paper>
    </>
  );
}

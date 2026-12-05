import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogContent,
  DialogTitle,
  Paper,
  Stack,
  TextField,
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
import { api, apiError } from "../api/client";
import { ConfirmDialog, PageHeader } from "../components/Controls";
import { SearchField, StatusFilter } from "../components/Filters";
import {
  OrganizationPicker,
  type OrganizationOption,
} from "../components/OrganizationPicker";
import { UserForm, type UserDetails } from "../components/UserForm";
import { useAuth } from "../context/AuthContext";
import { useListFilters } from "../hooks/useListFilters";
import {
  roles,
  type Paged,
  type Role,
  type Success,
  type User,
} from "../types/api";

const tenantRoles: Role[] = ["project_manager", "site_engineer", "contractor"];
const adminRoles: Role[] = ["organization_admin", ...tenantRoles];
const globalRoles: Role[] = ["super_admin", ...adminRoles];

const userColumns: GridColDef<User>[] = [
  {
    field: "name",
    headerName: "User",
    flex: 1,
    minWidth: 215,
    renderCell: ({ row }) => (
      <Stack sx={{ justifyContent: "center", height: "100%" }}>
        <Typography variant="body2" sx={{ fontWeight: 600 }}>
          {row.name}
        </Typography>
        <Typography variant="caption" color="text.secondary">
          {row.email}
        </Typography>
      </Stack>
    ),
  },
  {
    field: "role",
    headerName: "Role",
    width: 155,
    valueFormatter: (value: Role) => roles[value],
  },
];
const organizationColumn: GridColDef<User> = {
  field: "organizationName",
  headerName: "Organization",
  flex: 1,
  minWidth: 170,
  sortable: false,
  valueFormatter: (value: string | null) => value || "—",
};
const statusColumn: GridColDef<User> = {
  field: "isActive",
  headerName: "Status",
  width: 100,
  sortable: false,
  renderCell: ({ row }) => (
    <Chip
      size="small"
      color={row.isActive ? "success" : "default"}
      variant={row.isActive ? "outlined" : "filled"}
      label={row.isActive ? "Active" : "Inactive"}
    />
  ),
};

export function UsersPage() {
  const { user, updateUser } = useAuth();
  const queryClient = useQueryClient();
  const filters = useListFilters();
  const [role, setRole] = useState("");
  const [organization, setOrganization] = useState<OrganizationOption | null>(
    null,
  );
  const [editor, setEditor] = useState<User | "new" | null>(null);
  const [statusTarget, setStatusTarget] = useState<User | null>(null);
  const isGlobal = user?.role === "super_admin";
  const params = {
    ...filters.params,
    role: role || undefined,
    organizationId: organization?._id,
  };
  const list = useQuery({
    queryKey: ["users", params],
    queryFn: async ({ signal }) =>
      (await api.get<Paged<User>>("/users", { params, signal })).data,
    placeholderData: keepPreviousData,
  });

  const save = useMutation({
    mutationFn: async ({
      id,
      fields,
    }: {
      id?: string;
      fields: UserDetails;
    }) => {
      const response = id
        ? await api.patch<Success<User>>(`/users/${id}`, fields)
        : await api.post<Success<User>>("/users", fields);
      return response.data.data;
    },
    onSuccess: async (updated) => {
      if (user && user.id === updated.id) updateUser({ ...user, ...updated });
      await queryClient.invalidateQueries({ queryKey: ["users"] });
      setEditor(null);
    },
  });
  const changeStatus = useMutation({
    mutationFn: (target: User) =>
      api.patch(`/users/${target.id}/status`, { isActive: !target.isActive }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["users"] });
      setStatusTarget(null);
    },
  });

  const editing = editor && editor !== "new" ? editor : undefined;
  const columns: GridColDef<User>[] = [
    ...userColumns,
    ...(isGlobal ? [organizationColumn] : []),
    statusColumn,
    {
      field: "actions",
      headerName: "Actions",
      width: 180,
      sortable: false,
      align: "right",
      headerAlign: "right",
      renderCell: ({ row, tabIndex }) => {
        const canEdit =
          row.role !== "super_admin" &&
          (isGlobal ||
            row.role !== "organization_admin" ||
            row.id === user?.id);
        if (!canEdit) return "—";
        return (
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
            {row.id !== user?.id && (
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
            )}
          </Stack>
        );
      },
    },
  ];

  return (
    <>
      <PageHeader
        title="Users"
        description={
          isGlobal
            ? "Manage accounts across organizations."
            : "Manage accounts in your organization."
        }
        action={
          <Button
            variant="contained"
            startIcon={<Plus size={16} />}
            onClick={() => {
              save.reset();
              setEditor("new");
            }}
          >
            Add user
          </Button>
        }
      />
      <Paper component="section" variant="outlined" sx={{ minWidth: 0 }}>
        <div
          className={`grid gap-3 p-4 sm:grid-cols-2 ${isGlobal ? "xl:grid-cols-[1.3fr_1fr_1fr_1fr]" : "lg:grid-cols-[2fr_1fr_1fr]"}`}
        >
          <SearchField
            search={filters.search}
            onChange={filters.setSearch}
            placeholder="Name or email"
          />
          <TextField
            id="user-role-filter"
            select
            label="Role"
            value={role}
            onChange={(event) => {
              setRole(event.target.value);
              filters.resetPage();
            }}
            slotProps={{
              select: { native: true },
              inputLabel: { shrink: true },
            }}
          >
            <option value="">All roles</option>
            {(isGlobal ? globalRoles : adminRoles).map((value) => (
              <option key={value} value={value}>
                {roles[value]}
              </option>
            ))}
          </TextField>
          <StatusFilter
            status={filters.status}
            onChange={filters.changeStatus}
          />
          {isGlobal && (
            <OrganizationPicker
              value={organization}
              onChange={(selected) => {
                setOrganization(selected);
                filters.resetPage();
              }}
            />
          )}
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
            aria-label="Users"
            columns={columns}
            rows={list.isPlaceholderData ? [] : (list.data?.data ?? [])}
            rowCount={list.data?.pagination.total ?? -1}
            loading={list.isFetching}
            localeText={{ noRowsLabel: "No users found." }}
            {...filters.gridProps}
          />
        </Box>
      </Paper>
      {editor && (
        <Dialog
          open
          fullWidth
          maxWidth="sm"
          aria-labelledby="user-dialog-title"
          onClose={save.isPending ? undefined : () => setEditor(null)}
        >
          <DialogTitle id="user-dialog-title">
            {editing ? "Edit user" : "Add user"}
          </DialogTitle>
          <DialogContent dividers>
            <UserForm
              editing={editing}
              assignableRoles={isGlobal ? adminRoles : tenantRoles}
              showRole={!editing || editing.id !== user?.id}
              requireOrganization={!editing && isGlobal}
              busy={save.isPending}
              error={save.error ? apiError(save.error) : undefined}
              onCancel={() => setEditor(null)}
              onSave={(fields) => save.mutate({ id: editing?.id, fields })}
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

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useState, type FormEvent } from "react";
import { api, apiError } from "../api/client";
import {
  Button,
  ConfirmDialog,
  Feedback,
  Modal,
  PageHeader,
  Pagination,
  StatusBadge,
} from "../components/Controls";
import { SearchField, SelectField, StatusFilter } from "../components/Filters";
import { useAuth } from "../context/AuthContext";
import { useListFilters } from "../hooks/useListFilters";
import {
  roles,
  type Organization,
  type Paged,
  type Role,
  type Success,
  type User,
} from "../types/api";

const tenantRoles: Role[] = ["project_manager", "site_engineer", "contractor"];
const adminRoles: Role[] = ["organization_admin", ...tenantRoles];

async function getOrganizationOptions(signal: AbortSignal) {
  const organizations: Organization[] = [];
  let page = 1;
  while (true) {
    const { data } = await api.get<Paged<Organization>>("/organizations", {
      params: { page, limit: 100 },
      signal,
    });
    organizations.push(...data.data);
    if (page >= data.pagination.totalPages) return organizations;
    page += 1;
  }
}

type UserDetails = {
  name: string;
  email: string;
  phone: string;
  role?: string;
  password?: string;
  organizationId?: string;
};

export function UsersPage() {
  const { user, updateUser } = useAuth();
  const queryClient = useQueryClient();
  const filters = useListFilters();
  const [role, setRole] = useState("");
  const [organizationId, setOrganizationId] = useState("");
  const [editor, setEditor] = useState<User | "new" | null>(null);
  const [statusTarget, setStatusTarget] = useState<User | null>(null);
  const isGlobal = user?.role === "super_admin";
  const assignableRoles = isGlobal ? adminRoles : tenantRoles;

  const options = useQuery({
    queryKey: ["organizations", "options"],
    queryFn: ({ signal }) => getOrganizationOptions(signal),
    enabled: isGlobal,
  });
  const list = useQuery({
    queryKey: [
      "users",
      filters.page,
      filters.searchTerm,
      filters.status,
      role,
      organizationId,
    ],
    queryFn: async ({ signal }) =>
      (
        await api.get<Paged<User>>("/users", {
          params: {
            page: filters.page,
            search: filters.searchTerm,
            status: filters.status || undefined,
            role: role || undefined,
            organizationId: organizationId || undefined,
          },
          signal,
        })
      ).data,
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
  const showRole = !editing || editing.id !== user?.id;
  const activeOrganizations =
    options.data?.filter((organization) => organization.isActive) ?? [];
  const rows = list.data?.data ?? [];

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    save.mutate({
      id: editing?.id,
      fields: {
        name: String(fields.get("name")).trim(),
        email: String(fields.get("email")).trim(),
        phone: String(fields.get("phone")).trim(),
        ...(showRole && { role: String(fields.get("role")) }),
        ...(!editing && { password: String(fields.get("password")) }),
        ...(!editing &&
          isGlobal && { organizationId: String(fields.get("organizationId")) }),
      },
    });
  }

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
            variant="primary"
            onClick={() => {
              save.reset();
              setEditor("new");
            }}
          >
            <Plus size={16} aria-hidden />
            Add user
          </Button>
        }
      />
      <section className="card">
        <div
          className={`grid gap-3 border-b border-slate-200 p-4 sm:grid-cols-2 ${isGlobal ? "xl:grid-cols-[1.3fr_1fr_1fr_1fr]" : "lg:grid-cols-[2fr_1fr_1fr]"}`}
        >
          <SearchField
            search={filters.search}
            onChange={filters.setSearch}
            placeholder="Name or email"
          />
          <SelectField
            label="Role"
            value={role}
            onChange={(event) => {
              setRole(event.target.value);
              filters.setPage(1);
            }}
          >
            <option value="">All roles</option>
            {(isGlobal
              ? ["super_admin" as Role, ...adminRoles]
              : adminRoles
            ).map((value) => (
              <option key={value} value={value}>
                {roles[value]}
              </option>
            ))}
          </SelectField>
          <StatusFilter
            status={filters.status}
            onChange={filters.changeStatus}
          />
          {isGlobal && (
            <SelectField
              label="Organization"
              value={organizationId}
              disabled={options.isPending || options.isError}
              onChange={(event) => {
                setOrganizationId(event.target.value);
                filters.setPage(1);
              }}
            >
              <option value="">All organizations</option>
              {options.data?.map((organization) => (
                <option key={organization._id} value={organization._id}>
                  {organization.name}
                </option>
              ))}
            </SelectField>
          )}
        </div>
        {isGlobal && options.isError && (
          <div className="space-y-2 p-4">
            <Feedback error>{apiError(options.error)}</Feedback>
            <Button onClick={() => void options.refetch()}>
              Retry organization list
            </Button>
          </div>
        )}
        {list.isPending && (
          <div className="p-4">
            <Feedback>Loading users…</Feedback>
          </div>
        )}
        {list.isError && (
          <div className="space-y-2 p-4">
            <Feedback error>{apiError(list.error)}</Feedback>
            <Button onClick={() => void list.refetch()}>Try again</Button>
          </div>
        )}
        {list.isSuccess && !rows.length && (
          <div className="space-y-2 p-4">
            <Feedback>No users found.</Feedback>
            {filters.page > 1 && (
              <Button onClick={() => filters.setPage(1)}>
                Return to first page
              </Button>
            )}
          </div>
        )}
        {list.isSuccess && rows.length > 0 && (
          <>
            <div className="overflow-x-auto">
              <table
                aria-label="Users"
                className={`w-full text-sm ${isGlobal ? "min-w-[54rem]" : "min-w-[40rem]"}`}
              >
                <thead>
                  <tr>
                    <th scope="col">User</th>
                    <th scope="col">Role</th>
                    {isGlobal && <th scope="col">Organization</th>}
                    <th scope="col">Status</th>
                    <th scope="col" className="text-right">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((target) => {
                    const canEdit =
                      target.role !== "super_admin" &&
                      (isGlobal ||
                        target.role !== "organization_admin" ||
                        target.id === user?.id);
                    return (
                      <tr key={target.id}>
                        <td>
                          <p className="font-semibold">{target.name}</p>
                          <p className="text-xs text-slate-600">
                            {target.email}
                          </p>
                        </td>
                        <td>{roles[target.role]}</td>
                        {isGlobal && <td>{target.organizationName || "—"}</td>}
                        <td>
                          <StatusBadge active={target.isActive} />
                        </td>
                        <td>
                          <div className="flex justify-end gap-2">
                            {canEdit && (
                              <Button
                                aria-label={`Edit ${target.name}`}
                                onClick={() => {
                                  save.reset();
                                  setEditor(target);
                                }}
                              >
                                Edit
                              </Button>
                            )}
                            {canEdit && target.id !== user?.id && (
                              <Button
                                aria-label={`${target.isActive ? "Deactivate" : "Activate"} ${target.name}`}
                                onClick={() => {
                                  changeStatus.reset();
                                  setStatusTarget(target);
                                }}
                              >
                                {target.isActive ? "Deactivate" : "Activate"}
                              </Button>
                            )}
                            {!canEdit && (
                              <span className="px-3 text-slate-500">—</span>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Pagination info={list.data.pagination} onPage={filters.setPage} />
          </>
        )}
      </section>
      {editor && (
        <Modal
          title={editing ? "Edit user" : "Add user"}
          busy={save.isPending}
          onClose={() => setEditor(null)}
        >
          <form className="grid gap-4" onSubmit={submit}>
            <label className="label">
              Name
              <input
                className="field"
                name="name"
                required
                maxLength={120}
                defaultValue={editing?.name}
              />
            </label>
            <label className="label">
              Email
              <input
                className="field"
                name="email"
                type="email"
                required
                maxLength={254}
                defaultValue={editing?.email}
              />
            </label>
            {!editing && (
              <label className="label">
                Password
                <input
                  className="field"
                  name="password"
                  type="password"
                  autoComplete="new-password"
                  aria-describedby="password-requirements"
                  required
                  minLength={12}
                  maxLength={72}
                />
                <span
                  id="password-requirements"
                  className="text-xs font-normal text-slate-600"
                >
                  Use at least 12 characters with an uppercase letter, a
                  lowercase letter and a number.
                </span>
              </label>
            )}
            <label className="label">
              Phone
              <input
                className="field"
                name="phone"
                type="tel"
                maxLength={40}
                defaultValue={editing?.phone}
              />
            </label>
            {showRole && (
              <SelectField
                label="Role"
                name="role"
                defaultValue={editing?.role ?? ""}
                required
              >
                <option value="" disabled>
                  Select a role
                </option>
                {assignableRoles.map((value) => (
                  <option key={value} value={value}>
                    {roles[value]}
                  </option>
                ))}
              </SelectField>
            )}
            {!editing && isGlobal && (
              <SelectField
                label="Organization"
                name="organizationId"
                defaultValue=""
                required
                disabled={!activeOrganizations.length}
              >
                <option value="" disabled>
                  {options.isPending
                    ? "Loading organizations…"
                    : "Select an active organization"}
                </option>
                {activeOrganizations.map((organization) => (
                  <option key={organization._id} value={organization._id}>
                    {organization.name}
                  </option>
                ))}
              </SelectField>
            )}
            {!editing &&
              isGlobal &&
              options.isSuccess &&
              !activeOrganizations.length && (
                <Feedback>
                  Create or activate an organization before adding a user.
                </Feedback>
              )}
            {!editing && isGlobal && options.isError && (
              <div className="space-y-2">
                <Feedback error>{apiError(options.error)}</Feedback>
                <Button onClick={() => void options.refetch()}>
                  Retry organization list
                </Button>
              </div>
            )}
            {save.error && <Feedback error>{apiError(save.error)}</Feedback>}
            <div className="flex justify-end gap-2">
              <Button onClick={() => setEditor(null)} disabled={save.isPending}>
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                disabled={
                  save.isPending ||
                  (!editing && isGlobal && !activeOrganizations.length)
                }
              >
                {save.isPending ? "Saving…" : "Save user"}
              </Button>
            </div>
          </form>
        </Modal>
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

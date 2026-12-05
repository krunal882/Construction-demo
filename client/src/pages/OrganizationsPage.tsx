import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useState, type FormEvent } from "react";
import { api, apiError, getData } from "../api/client";
import {
  Button,
  ConfirmDialog,
  Feedback,
  Modal,
  PageHeader,
  Pagination,
  StatusBadge,
} from "../components/Controls";
import { SearchField, StatusFilter } from "../components/Filters";
import { useAuth } from "../context/AuthContext";
import { useListFilters } from "../hooks/useListFilters";
import type { Organization, Paged, Success } from "../types/api";

type Details = Pick<Organization, "name" | "email" | "phone" | "address"> & {
  slug?: string;
};

function OrganizationFields({
  organization,
  allowSlug,
}: {
  organization?: Organization;
  allowSlug: boolean;
}) {
  return (
    <>
      <label className="label">
        Name
        <input
          className="field"
          name="name"
          required
          maxLength={120}
          defaultValue={organization?.name}
        />
      </label>
      {allowSlug && (
        <label className="label">
          Slug
          <input
            className="field"
            name="slug"
            required
            maxLength={80}
            pattern="[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*"
            title="Use letters and numbers separated by single hyphens"
            defaultValue={organization?.slug}
            placeholder="example-construction"
          />
        </label>
      )}
      <label className="label">
        Email
        <input
          className="field"
          name="email"
          type="email"
          required
          maxLength={254}
          defaultValue={organization?.email}
        />
      </label>
      <label className="label">
        Phone
        <input
          className="field"
          name="phone"
          type="tel"
          required
          maxLength={40}
          defaultValue={organization?.phone}
        />
      </label>
      <label className="label">
        Address
        <textarea
          className="field"
          name="address"
          required
          maxLength={250}
          rows={2}
          defaultValue={organization?.address}
        />
      </label>
    </>
  );
}

function readDetails(
  event: FormEvent<HTMLFormElement>,
  allowSlug: boolean,
): Details {
  const fields = new FormData(event.currentTarget);
  return {
    name: String(fields.get("name")).trim(),
    email: String(fields.get("email")).trim(),
    phone: String(fields.get("phone")).trim(),
    address: String(fields.get("address")).trim(),
    ...(allowSlug && { slug: String(fields.get("slug")).trim() }),
  };
}

export function OrganizationsPage() {
  const filters = useListFilters();
  const queryClient = useQueryClient();
  const [editor, setEditor] = useState<Organization | "new" | null>(null);
  const [statusTarget, setStatusTarget] = useState<Organization | null>(null);
  const list = useQuery({
    queryKey: [
      "organizations",
      "list",
      filters.page,
      filters.searchTerm,
      filters.status,
    ],
    queryFn: async ({ signal }) =>
      (
        await api.get<Paged<Organization>>("/organizations", {
          params: {
            page: filters.page,
            search: filters.searchTerm,
            status: filters.status || undefined,
          },
          signal,
        })
      ).data,
  });

  const save = useMutation({
    mutationFn: ({ id, fields }: { id?: string; fields: Details }) =>
      id
        ? api.patch(`/organizations/${id}`, fields)
        : api.post("/organizations", fields),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["organizations"] });
      await queryClient.invalidateQueries({ queryKey: ["users"] });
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

  const rows = list.data?.data ?? [];
  return (
    <>
      <PageHeader
        title="Organizations"
        description="Manage construction companies and their access."
        action={
          <Button
            variant="primary"
            onClick={() => {
              save.reset();
              setEditor("new");
            }}
          >
            <Plus size={16} aria-hidden />
            Add organization
          </Button>
        }
      />
      <section className="card">
        <div className="grid gap-3 border-b border-slate-200 p-4 sm:grid-cols-[minmax(0,20rem)_11rem]">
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
        {list.isPending && (
          <div className="p-4">
            <Feedback>Loading organizations…</Feedback>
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
            <Feedback>No organizations found.</Feedback>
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
                aria-label="Organizations"
                className="w-full min-w-[42rem] text-sm"
              >
                <thead>
                  <tr>
                    <th scope="col">Organization</th>
                    <th scope="col">Contact</th>
                    <th scope="col">Status</th>
                    <th scope="col" className="text-right">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((organization) => (
                    <tr key={organization._id}>
                      <td>
                        <p className="font-semibold">{organization.name}</p>
                        <p className="text-xs text-slate-600">
                          {organization.slug}
                        </p>
                      </td>
                      <td>
                        <p>{organization.email}</p>
                        <p className="text-xs text-slate-600">
                          {organization.phone}
                        </p>
                      </td>
                      <td>
                        <StatusBadge active={organization.isActive} />
                      </td>
                      <td>
                        <div className="flex justify-end gap-2">
                          <Button
                            aria-label={`Edit ${organization.name}`}
                            onClick={() => {
                              save.reset();
                              setEditor(organization);
                            }}
                          >
                            Edit
                          </Button>
                          <Button
                            aria-label={`${organization.isActive ? "Deactivate" : "Activate"} ${organization.name}`}
                            onClick={() => {
                              changeStatus.reset();
                              setStatusTarget(organization);
                            }}
                          >
                            {organization.isActive ? "Deactivate" : "Activate"}
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination info={list.data.pagination} onPage={filters.setPage} />
          </>
        )}
      </section>
      {editor && (
        <Modal
          title={editor === "new" ? "Add organization" : "Edit organization"}
          busy={save.isPending}
          onClose={() => setEditor(null)}
        >
          <form
            className="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              save.mutate({
                id: editor === "new" ? undefined : editor._id,
                fields: readDetails(event, true),
              });
            }}
          >
            <OrganizationFields
              organization={editor === "new" ? undefined : editor}
              allowSlug
            />
            {save.error && <Feedback error>{apiError(save.error)}</Feedback>}
            <div className="flex justify-end gap-2">
              <Button onClick={() => setEditor(null)} disabled={save.isPending}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" disabled={save.isPending}>
                {save.isPending ? "Saving…" : "Save organization"}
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
    mutationFn: async (fields: Details) =>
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
      <section className="card max-w-xl p-5">
        {settings.isError ? (
          <div className="space-y-2">
            <Feedback error>{apiError(settings.error)}</Feedback>
            <Button onClick={() => void settings.refetch()}>Try again</Button>
          </div>
        ) : settings.data ? (
          <form
            className="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              save.mutate(readDetails(event, false));
            }}
          >
            <p className="text-sm text-slate-600">
              Organization slug{" "}
              <span className="ml-2 font-medium text-slate-900">
                {settings.data.slug}
              </span>
            </p>
            <OrganizationFields
              organization={settings.data}
              allowSlug={false}
            />
            {save.error && <Feedback error>{apiError(save.error)}</Feedback>}
            {save.isSuccess && (
              <Feedback>Organization settings saved.</Feedback>
            )}
            <div>
              <Button variant="primary" type="submit" disabled={save.isPending}>
                {save.isPending ? "Saving…" : "Save settings"}
              </Button>
            </div>
          </form>
        ) : (
          <Feedback>Loading organization settings…</Feedback>
        )}
      </section>
    </>
  );
}

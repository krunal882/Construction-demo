import {
  Alert,
  Button,
  Chip,
  Dialog,
  DialogContent,
  DialogTitle,
  Stack,
  Tab,
  Tabs,
  TextField,
  Typography,
} from "@mui/material";
import type { GridColDef } from "@mui/x-data-grid";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { z } from "zod";
import { apiError, getData } from "../../api/client";
import { saveWork } from "../../api/project-work";
import { PageHeader } from "../../components/Controls";
import {
  OrganizationPicker,
  type OrganizationOption,
} from "../../components/OrganizationPicker";
import { useAuth } from "../../context/AuthContext";
import {
  budgetText,
  workDate,
  workLabel,
  type Project,
} from "../../types/work";
import {
  movementTypes,
  requestStatuses,
  type Material,
  type MaterialRequest,
  type Movement,
  type PickerRecord,
} from "../../types/operations";
import { ProjectPicker, type ProjectOption } from "../projects/ProjectPicker";
import { OperationDialog, useOperationKey } from "./OperationDialog";
import {
  allDates,
  dateParams,
  DateFilters,
  OperationsPicker,
  OperationsTable,
  OpsRowActions,
  SelectFilter,
  StatusChip,
} from "./OperationsTable";

const integerInput = z
  .string()
  .trim()
  .regex(/^\d+$/, "Enter a non-negative whole number")
  .transform(Number)
  .pipe(z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER));
const materialForm = z.object({
  name: z.string().trim().min(1).max(120),
  sku: z.string().trim().min(1).max(60),
  category: z.string().trim().min(1).max(120),
  unit: z.string().trim().min(1).max(40),
  reorderLevel: integerInput,
  stockQuantity: integerInput,
  unitCostPaise: integerInput,
  description: z.string().trim().max(2000),
});
const materialFields = [
  ["name", "Material name"],
  ["sku", "SKU"],
  ["category", "Category"],
  ["unit", "Base unit"],
  ["stockQuantity", "Opening stock"],
  ["reorderLevel", "Reorder level"],
  ["unitCostPaise", "Unit cost (paise)"],
  ["description", "Description"],
] as const;

function MaterialEditor({
  material,
  onClose,
}: {
  material?: Material;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const { control, handleSubmit } = useForm<
    z.input<typeof materialForm>,
    unknown,
    z.output<typeof materialForm>
  >({
    resolver: zodResolver(materialForm),
    defaultValues: {
      name: material?.name ?? "",
      sku: material?.sku ?? "",
      category: material?.category ?? "",
      unit: material?.unit ?? "",
      reorderLevel: String(material?.reorderLevel ?? 0),
      stockQuantity: "0",
      unitCostPaise: String(material?.unitCostPaise ?? 0),
      description: material?.description ?? "",
    },
  });
  const save = useMutation({
    mutationFn: ({ stockQuantity, ...fields }: z.output<typeof materialForm>) =>
      saveWork<Material>(
        material ? "patch" : "post",
        material ? `/materials/${material.id}` : "/materials",
        material ? fields : { ...fields, stockQuantity },
      ),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ["operations"] });
      onClose();
    },
  });
  return (
    <Dialog
      open
      fullWidth
      maxWidth="sm"
      aria-labelledby="material-editor-title"
      onClose={save.isPending ? undefined : onClose}
    >
      <DialogTitle id="material-editor-title">
        {material ? "Edit material" : "Add material"}
      </DialogTitle>
      <DialogContent dividers>
        <Stack
          component="form"
          noValidate
          spacing={2}
          onSubmit={handleSubmit((value) => save.mutate(value))}
        >
          {materialFields
            .filter(([name]) => !material || name !== "stockQuantity")
            .map(([name, label]) => (
              <Controller
                key={name}
                name={name}
                control={control}
                render={({ field: { ref, ...field }, fieldState }) => (
                  <TextField
                    {...field}
                    inputRef={ref}
                    label={label}
                    required={name !== "description"}
                    disabled={save.isPending}
                    multiline={name === "description"}
                    error={Boolean(fieldState.error)}
                    helperText={fieldState.error?.message}
                  />
                )}
              />
            ))}
          {save.error && <Alert severity="error">{apiError(save.error)}</Alert>}
          <Stack
            direction="row"
            spacing={1}
            sx={{ justifyContent: "flex-end" }}
          >
            <Button disabled={save.isPending} onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="contained" loading={save.isPending}>
              Save material
            </Button>
          </Stack>
        </Stack>
      </DialogContent>
    </Dialog>
  );
}

function StockAdjustment({
  material,
  onClose,
}: {
  material: Material;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const idempotency = useOperationKey();
  const save = useMutation({
    mutationFn: (input: object) =>
      saveWork("post", `/materials/${material.id}/adjustments`, {
        ...input,
        operationKey: idempotency(input),
      }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ["operations"] });
      onClose();
    },
  });
  return (
    <OperationDialog
      title={`Adjust stock · ${material.name}`}
      action="Record adjustment"
      pending={save.isPending}
      error={save.error ? apiError(save.error) : undefined}
      onClose={onClose}
      onSubmit={(values) => {
        const operation = String(values.get("operation"));
        save.mutate({
          direction: operation.endsWith("in") ? "in" : "out",
          ...(operation.startsWith("adjustment") && { type: "adjustment" }),
          quantity: Number(values.get("quantity")),
          reason: String(values.get("reason")),
        });
      }}
    >
      <Typography variant="body2">
        Physical {material.stockQuantity} · Reserved {material.reservedQuantity}{" "}
        · Available {material.availableQuantity} {material.unit}
      </Typography>
      <TextField
        select
        name="operation"
        label="Operation"
        defaultValue="stock_in"
        slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}
      >
        <option value="stock_in">Add stock</option>
        <option value="stock_out">Remove unreserved stock</option>
        <option value="adjustment_in">Correct stock upward</option>
        <option value="adjustment_out">Correct stock downward</option>
      </TextField>
      <TextField
        name="quantity"
        label="Quantity"
        type="number"
        required
        slotProps={{ htmlInput: { min: 1, step: 1 } }}
      />
      <TextField name="reason" label="Reason" required multiline minRows={2} />
    </OperationDialog>
  );
}

function RequestEditor({
  project,
  onClose,
}: {
  project?: ProjectOption;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const idempotency = useOperationKey();
  const [selectedProject, setProject] = useState<ProjectOption | null>(
    project ?? null,
  );
  const [material, setMaterial] = useState<PickerRecord | null>(null);
  const [formError, setFormError] = useState("");
  const availability = useQuery({
    queryKey: ["operations", "material", material?.id],
    enabled: Boolean(material),
    queryFn: ({ signal }) =>
      getData<Material>(`/materials/${material?.id}`, signal),
  });
  const save = useMutation({
    mutationFn: (input: object) =>
      saveWork("post", "/material-requests", {
        ...input,
        idempotencyKey: idempotency(input),
      }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ["operations"] });
      onClose();
    },
    onError: () =>
      client.invalidateQueries({
        queryKey: ["operations", "material", material?.id],
      }),
  });
  return (
    <OperationDialog
      title="Request materials"
      action="Submit request"
      pending={save.isPending}
      error={save.error ? apiError(save.error) : formError || undefined}
      onClose={onClose}
      onSubmit={(values) => {
        if (!selectedProject || !material) {
          setFormError("Select a project and an active material");
          return;
        }
        setFormError("");
        save.mutate({
          projectId: selectedProject.id,
          materialId: material.id,
          quantity: Number(values.get("quantity")),
          purpose: String(values.get("purpose")).trim(),
          requiredDate: String(values.get("requiredDate")),
        });
      }}
    >
      {project ? (
        <TextField
          label="Project"
          value={project.name}
          slotProps={{ input: { readOnly: true } }}
        />
      ) : (
        <ProjectPicker value={selectedProject} onChange={setProject} required />
      )}
      <OperationsPicker
        path="/materials"
        label="Material"
        params={{ status: "active" }}
        required
        value={availability.data ?? material}
        onChange={setMaterial}
      />
      <TextField
        name="quantity"
        label="Requested quantity"
        type="number"
        required
        slotProps={{ htmlInput: { min: 1, step: 1 } }}
      />
      <TextField
        name="purpose"
        label="Purpose"
        required
        multiline
        minRows={2}
        slotProps={{ htmlInput: { maxLength: 2000 } }}
      />
      <TextField
        name="requiredDate"
        label="Required date"
        type="date"
        required
        slotProps={{ inputLabel: { shrink: true } }}
      />
    </OperationDialog>
  );
}

type RequestAction = "cancel" | "consume" | "release";
function RequestActionDialog({
  record,
  action,
  onClose,
}: {
  record: MaterialRequest;
  action: RequestAction;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const idempotency = useOperationKey();
  const save = useMutation({
    mutationFn: (input: object) =>
      saveWork(
        "post",
        `/material-requests/${record.id}/${action}`,
        action === "consume"
          ? { ...input, operationKey: idempotency(input) }
          : input,
      ),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ["operations"] });
      onClose();
    },
  });
  return (
    <OperationDialog
      title={`${workLabel(action)} · ${record.materialName ?? "Material request"}`}
      action={workLabel(action)}
      pending={save.isPending}
      error={save.error ? apiError(save.error) : undefined}
      onClose={onClose}
      onSubmit={(values) =>
        save.mutate({
          reason: String(values.get("reason")),
          ...(action === "consume" && {
            quantity: Number(values.get("quantity")),
          }),
        })
      }
    >
      <Typography variant="body2">
        Remaining reservation {record.remainingQuantity} {record.unit}
      </Typography>
      {action === "consume" && (
        <TextField
          name="quantity"
          label="Consumed quantity"
          type="number"
          required
          slotProps={{
            htmlInput: { min: 1, max: record.remainingQuantity, step: 1 },
          }}
        />
      )}
      <TextField
        name="reason"
        label="Reason"
        multiline
        minRows={2}
        required={action === "release"}
      />
    </OperationDialog>
  );
}

export function MaterialRequestsPanel({ project }: { project?: Project }) {
  const { user } = useAuth();
  const [selectedProject, setProject] = useState<ProjectOption | null>(null);
  const [material, setMaterial] = useState<PickerRecord | null>(null);
  const [dates, setDates] = useState(allDates);
  const [requester, setRequester] = useState<PickerRecord | null>(null);
  const [editor, setEditor] = useState(false);
  const [action, setAction] = useState<{
    record: MaterialRequest;
    action: RequestAction;
  } | null>(null);
  const allowRequest = [
    "organization_admin",
    "project_manager",
    "site_engineer",
  ].includes(user?.role ?? "");
  const readUserDirectory =
    user?.role === "organization_admin" || user?.role === "super_admin";
  const manage =
    user?.role === "organization_admin" || user?.role === "project_manager";
  const columns: GridColDef<MaterialRequest>[] = [
    {
      field: "materialName",
      headerName: "Material",
      flex: 1,
      minWidth: 155,
      sortable: false,
    },
    {
      field: "projectName",
      headerName: "Project",
      flex: 1,
      minWidth: 150,
      sortable: false,
    },
    { field: "quantity", headerName: "Requested", width: 105 },
    {
      field: "consumedQuantity",
      headerName: "Consumed",
      width: 100,
      sortable: false,
    },
    {
      field: "remainingQuantity",
      headerName: "Remaining",
      width: 100,
      sortable: false,
    },
    {
      field: "requesterName",
      headerName: "Requester",
      width: 145,
      sortable: false,
    },
    {
      field: "createdAt",
      headerName: "Requested on",
      width: 125,
      valueFormatter: (value: string) => workDate(value),
    },
    {
      field: "status",
      headerName: "Status",
      width: 150,
      renderCell: ({ row }) => <StatusChip value={row.status} />,
    },
  ];
  if (allowRequest)
    columns.push({
      field: "actions",
      headerName: "Actions",
      width: manage ? 190 : 110,
      sortable: false,
      renderCell: ({ row, tabIndex }) => (
        <OpsRowActions>
          {row.canCancel && (
            <Button
              tabIndex={tabIndex}
              aria-label={`Cancel request for ${row.materialName}`}
              onClick={() => setAction({ record: row, action: "cancel" })}
            >
              Cancel
            </Button>
          )}
          {row.canConsume && (
            <Button
              tabIndex={tabIndex}
              aria-label={`Consume ${row.materialName}`}
              onClick={() => setAction({ record: row, action: "consume" })}
            >
              Consume
            </Button>
          )}
          {row.canConsume && (
            <Button
              tabIndex={tabIndex}
              aria-label={`Release ${row.materialName}`}
              onClick={() => setAction({ record: row, action: "release" })}
            >
              Release
            </Button>
          )}
        </OpsRowActions>
      ),
    });
  return (
    <Stack spacing={2}>
      {allowRequest && (
        <Button
          variant="contained"
          sx={{ alignSelf: "flex-start" }}
          onClick={() => setEditor(true)}
        >
          Request materials
        </Button>
      )}
      <OperationsTable
        label="Material requests"
        path="/material-requests"
        columns={columns}
        searchLabel="Purpose"
        statusOptions={requestStatuses}
        params={{
          projectId: project?.id ?? selectedProject?.id,
          materialId: material?.id,
          requestedBy: requester?.id,
          ...dateParams(dates),
        }}
        extraFilters={
          <>
            {!project && (
              <ProjectPicker value={selectedProject} onChange={setProject} />
            )}
            <OperationsPicker
              path="/materials"
              label="Material"
              value={material}
              onChange={setMaterial}
            />
            {readUserDirectory && (
              <OperationsPicker
                path="/users"
                label="Requester"
                value={requester}
                onChange={setRequester}
              />
            )}
            <DateFilters value={dates} onChange={setDates} />
          </>
        }
      />
      {editor && (
        <RequestEditor
          project={project ?? selectedProject ?? undefined}
          onClose={() => setEditor(false)}
        />
      )}
      {action && (
        <RequestActionDialog
          record={action.record}
          action={action.action}
          onClose={() => setAction(null)}
        />
      )}
    </Stack>
  );
}

function StockMovements({
  selection,
  onSelect,
}: {
  selection: PickerRecord | null;
  onSelect: (material: PickerRecord | null) => void;
}) {
  const [type, setType] = useState("");
  const [project, setProject] = useState<ProjectOption | null>(null);
  const [dates, setDates] = useState(allDates);
  const columns: GridColDef<Movement>[] = [
    {
      field: "materialName",
      headerName: "Material",
      flex: 1,
      minWidth: 150,
      sortable: false,
    },
    {
      field: "type",
      headerName: "Movement",
      minWidth: 145,
      valueFormatter: (value: string) => workLabel(value),
    },
    { field: "quantity", headerName: "Quantity", width: 90 },
    {
      field: "stockDelta",
      headerName: "Stock change",
      width: 110,
      sortable: false,
    },
    {
      field: "reservedDelta",
      headerName: "Reserve change",
      width: 120,
      sortable: false,
    },
    {
      field: "stockAfter",
      headerName: "Resulting stock",
      width: 115,
      sortable: false,
    },
    {
      field: "reservedAfter",
      headerName: "Resulting reserved",
      width: 135,
      sortable: false,
    },
    {
      field: "projectName",
      headerName: "Project",
      width: 150,
      sortable: false,
    },
    { field: "actorName", headerName: "Actor", width: 135, sortable: false },
    { field: "reason", headerName: "Reason", width: 230, sortable: false },
    {
      field: "createdAt",
      headerName: "Timestamp",
      width: 180,
      valueFormatter: (value: string) => new Date(value).toLocaleString(),
    },
  ];
  return (
    <OperationsTable
      label="Stock movements"
      path="/inventory-movements"
      columns={columns}
      searchLabel="Movement reason"
      params={{
        materialId: selection?.id,
        type: type || undefined,
        projectId: project?.id,
        ...dateParams(dates),
      }}
      extraFilters={
        <>
          <OperationsPicker
            path="/materials"
            label="Material"
            value={selection}
            onChange={onSelect}
          />
          <ProjectPicker value={project} onChange={setProject} />
          <SelectFilter
            label="Movement type"
            value={type}
            options={movementTypes}
            onChange={setType}
          />
          <DateFilters value={dates} onChange={setDates} />
        </>
      }
    />
  );
}

export function InventoryPage() {
  const { user } = useAuth();
  const client = useQueryClient();
  const [tab, setTab] = useState("materials");
  const [category, setCategory] = useState("");
  const [lowStock, setLowStock] = useState(false);
  const [organization, setOrganization] = useState<OrganizationOption | null>(
    null,
  );
  const [editor, setEditor] = useState<Material | "new" | null>(null);
  const [adjustment, setAdjustment] = useState<Material | null>(null);
  const [movementMaterial, setMovementMaterial] = useState<PickerRecord | null>(
    null,
  );
  const [statusTarget, setStatusTarget] = useState<Material | null>(null);
  const admin = user?.role === "organization_admin";
  const global = user?.role === "super_admin";
  const ledger = admin || global || user?.role === "project_manager";
  const status = useMutation({
    mutationFn: (record: Material) =>
      saveWork("patch", `/materials/${record.id}/status`, {
        isActive: !record.isActive,
      }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ["operations"] });
      setStatusTarget(null);
    },
  });
  const columns: GridColDef<Material>[] = [
    { field: "name", headerName: "Material", minWidth: 165, flex: 1 },
    { field: "sku", headerName: "SKU", width: 160 },
    { field: "category", headerName: "Category", width: 125 },
    { field: "unit", headerName: "Unit", width: 85, sortable: false },
    { field: "stockQuantity", headerName: "Physical", width: 90 },
    { field: "reservedQuantity", headerName: "Reserved", width: 95 },
    {
      field: "availableQuantity",
      headerName: "Available",
      width: 120,
      sortable: false,
      renderCell: ({ row }) => (
        <Chip
          size="small"
          label={row.availableQuantity}
          color={row.lowStock ? "warning" : "default"}
          variant="outlined"
        />
      ),
    },
    { field: "reorderLevel", headerName: "Reorder level", width: 105 },
    ...(ledger
      ? [
          {
            field: "unitCostPaise",
            headerName: "Unit cost",
            width: 120,
            sortable: false,
            valueFormatter: (value: number) => budgetText(value),
          },
        ]
      : []),
    {
      field: "isActive",
      headerName: "Status",
      width: 110,
      sortable: false,
      renderCell: ({ row }) => (
        <StatusChip value={row.isActive ? "active" : "inactive"} />
      ),
    },
  ];
  if (ledger)
    columns.push({
      field: "actions",
      headerName: "Actions",
      width: admin ? 335 : 110,
      sortable: false,
      renderCell: ({ row, tabIndex }) => (
        <OpsRowActions>
          <Button
            tabIndex={tabIndex}
            aria-label={`Movements for ${row.name}`}
            onClick={() => {
              setMovementMaterial(row);
              setTab("movements");
            }}
          >
            Movements
          </Button>
          {admin && (
            <>
              <Button
                tabIndex={tabIndex}
                aria-label={`Edit ${row.name}`}
                onClick={() => setEditor(row)}
              >
                Edit
              </Button>
              <Button
                tabIndex={tabIndex}
                disabled={!row.isActive}
                aria-label={`Adjust stock for ${row.name}`}
                onClick={() => setAdjustment(row)}
              >
                Adjust stock
              </Button>
              <Button
                tabIndex={tabIndex}
                aria-label={`${row.isActive ? "Deactivate" : "Activate"} ${row.name}`}
                onClick={() => {
                  status.reset();
                  setStatusTarget(row);
                }}
              >
                {row.isActive ? "Deactivate" : "Activate"}
              </Button>
            </>
          )}
        </OpsRowActions>
      ),
    });
  return (
    <>
      <PageHeader
        title="Inventory"
        description="Shared material stock, reservations and movements."
      />
      <Tabs
        aria-label="Inventory views"
        value={tab}
        onChange={(_event, value: string) => setTab(value)}
        sx={{ mb: 2 }}
        variant="scrollable"
      >
        <Tab label="Materials" value="materials" />
        <Tab label="Material requests" value="requests" />
        {ledger && <Tab label="Stock movements" value="movements" />}
      </Tabs>
      {tab === "materials" && (
        <Stack spacing={2}>
          {admin && (
            <Button
              variant="contained"
              sx={{ alignSelf: "flex-start" }}
              onClick={() => setEditor("new")}
            >
              Add material
            </Button>
          )}
          <OperationsTable
            label="Materials"
            path="/materials"
            columns={columns}
            initialSort="name"
            initialOrder="asc"
            searchLabel="Material name or SKU"
            statusOptions={["active", "inactive"]}
            params={{
              category: category.trim() || undefined,
              lowStock: lowStock ? "true" : undefined,
              organizationId: organization?._id,
            }}
            extraFilters={
              <>
                <TextField
                  label="Category"
                  value={category}
                  onChange={(event) =>
                    setCategory(event.target.value.slice(0, 120))
                  }
                />
                <Button
                  variant={lowStock ? "contained" : "outlined"}
                  aria-pressed={lowStock}
                  onClick={() => setLowStock(!lowStock)}
                >
                  Low stock only
                </Button>
                {global && (
                  <OrganizationPicker
                    value={organization}
                    onChange={setOrganization}
                  />
                )}
              </>
            }
          />
        </Stack>
      )}
      {tab === "requests" && <MaterialRequestsPanel />}
      {tab === "movements" && ledger && (
        <StockMovements
          selection={movementMaterial}
          onSelect={setMovementMaterial}
        />
      )}
      {editor && (
        <MaterialEditor
          material={editor === "new" ? undefined : editor}
          onClose={() => setEditor(null)}
        />
      )}
      {adjustment && (
        <StockAdjustment
          material={adjustment}
          onClose={() => setAdjustment(null)}
        />
      )}
      {statusTarget && (
        <OperationDialog
          title={`${statusTarget.isActive ? "Deactivate" : "Activate"} ${statusTarget.name}`}
          action={statusTarget.isActive ? "Deactivate" : "Activate"}
          pending={status.isPending}
          error={status.error ? apiError(status.error) : undefined}
          onClose={() => setStatusTarget(null)}
          onSubmit={() => status.mutate(statusTarget)}
        >
          <Typography variant="body2">
            {statusTarget.isActive
              ? "Inactive materials cannot be requested or adjusted."
              : "This material will be available for new requests."}
          </Typography>
        </OperationDialog>
      )}
    </>
  );
}

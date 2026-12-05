import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  LinearProgress,
  MenuItem,
  Snackbar,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { DataGrid, type GridColDef } from "@mui/x-data-grid";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { api, apiError } from "../../api/client";
import { workList } from "../../api/project-work";
import { ConfirmDelete } from "../../components/ConfirmDelete";
import { PageHeader } from "../../components/Controls";
import { useAuth } from "../../context/AuthContext";
import { ProjectPicker, type ProjectOption } from "../projects/ProjectPicker";

const categories = {
  project_document: "Project document",
  blueprint: "Blueprint",
  site_photo: "Site photo",
  task_attachment: "Task attachment",
  invoice: "Invoice attachment",
  other: "Other",
};
type Category = keyof typeof categories;
type Attachment = { resourceType: "task" | "invoice"; resourceId: string };
type DocumentRow = Partial<Attachment> & {
  id: string;
  projectName?: string;
  title: string;
  category: Category;
  originalName: string;
  mimeType: string;
  size: number;
  uploader?: string;
  createdAt: string;
  canDelete: boolean;
};

function sizeLabel(size: number) {
  return size < 1024
    ? size + " B"
    : size < 1024 * 1024
      ? (size / 1024).toFixed(1) + " KB"
      : (size / (1024 * 1024)).toFixed(1) + " MB";
}

function UploadDialog({
  projectId,
  attachment,
  onClose,
  onUploaded,
}: {
  projectId?: string;
  attachment?: Attachment;
  onClose: () => void;
  onUploaded: () => void;
}) {
  const client = useQueryClient();
  const { user } = useAuth();
  const [project, setProject] = useState<ProjectOption | null>(null);
  const [file, setFile] = useState<File>();
  const [category, setCategory] = useState<Category>(
    attachment?.resourceType === "task"
      ? "task_attachment"
      : attachment?.resourceType === "invoice"
        ? "invoice"
        : user?.role === "contractor"
          ? "task_attachment"
          : "project_document",
  );
  const [progress, setProgress] = useState(0);
  const upload = useMutation({
    mutationFn: (form: FormData) =>
      api.post("/documents", form, {
        onUploadProgress: (event) => {
          if (event.total)
            setProgress(Math.round((event.loaded / event.total) * 100));
        },
      }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ["documents"] });
      onUploaded();
    },
  });
  const association =
    category === "task_attachment"
      ? "task"
      : category === "invoice"
        ? "invoice"
        : undefined;
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file || !(projectId || project)) return;
    const form = new FormData(event.currentTarget);
    form.set("projectId", projectId ?? project?.id ?? "");
    form.set("category", category);
    if (association) {
      form.set("resourceType", association);
      if (attachment) form.set("resourceId", attachment.resourceId);
    }
    form.set("file", file);
    upload.mutate(form);
  }
  return (
    <Dialog
      open
      fullWidth
      maxWidth="sm"
      onClose={upload.isPending ? undefined : onClose}
    >
      <form onSubmit={submit}>
        <DialogTitle>Upload document</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2}>
            {!projectId && (
              <ProjectPicker value={project} onChange={setProject} />
            )}
            {!attachment && (
              <TextField
                select
                label="Category"
                value={category}
                onChange={(event) =>
                  setCategory(event.target.value as Category)
                }
              >
                {(Object.entries(categories) as [Category, string][])
                  .filter(([value]) =>
                    user?.role === "contractor"
                      ? ["task_attachment", "invoice"].includes(value)
                      : value !== "invoice" || user?.role !== "site_engineer",
                  )
                  .map(([value, label]) => (
                    <MenuItem key={value} value={value}>
                      {label}
                    </MenuItem>
                  ))}
              </TextField>
            )}
            {association && !attachment && (
              <TextField
                required
                name="resourceId"
                label={association === "task" ? "Task ID" : "Invoice ID"}
                helperText="To attach without entering an ID, open the task or invoice."
              />
            )}
            <TextField
              autoFocus
              required
              name="title"
              label="Title"
              slotProps={{ htmlInput: { maxLength: 120 } }}
            />
            <TextField
              name="description"
              label="Description"
              multiline
              minRows={2}
              slotProps={{ htmlInput: { maxLength: 2000 } }}
            />
            <input
              type="file"
              aria-label="Document file"
              required
              accept=".pdf,.jpg,.jpeg,.png,.webp"
              onChange={(event) => setFile(event.target.files?.[0])}
            />
            <Typography variant="caption" color="text.secondary">
              {file
                ? file.name + " · " + sizeLabel(file.size)
                : "PDF, JPEG, PNG or WebP"}
            </Typography>
            {upload.isPending && (
              <LinearProgress
                aria-label="Upload progress"
                variant="determinate"
                value={progress}
              />
            )}
            {upload.error && (
              <Alert severity="error">{apiError(upload.error)}</Alert>
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={upload.isPending}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="contained"
            loading={upload.isPending}
            disabled={!file || !(projectId || project)}
          >
            Upload
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}

export function DocumentsWorkspace({
  projectId,
  attachment,
  canUpload = true,
}: {
  projectId?: string;
  attachment?: Attachment;
  canUpload?: boolean;
}) {
  const { user } = useAuth();
  const client = useQueryClient();
  const [project, setProject] = useState<ProjectOption | null>(null);
  const [category, setCategory] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [upload, setUpload] = useState(false);
  const [selected, setSelected] = useState<DocumentRow | null>(null);
  const [feedback, setFeedback] = useState("");
  const [downloadError, setDownloadError] = useState("");
  const params = {
    projectId: projectId ?? project?.id,
    ...attachment,
    category: category || undefined,
    search,
    page: page + 1,
    limit: 10,
  };
  const query = useQuery({
    queryKey: ["documents", params],
    queryFn: ({ signal }) =>
      workList<DocumentRow>("/documents", params, signal),
    placeholderData: (previous) => previous,
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.delete("/documents/" + id),
    onSuccess: async () => {
      setSelected(null);
      setFeedback("Document deleted");
      await client.invalidateQueries({ queryKey: ["documents"] });
    },
  });
  async function download(row: DocumentRow) {
    setDownloadError("");
    try {
      const response = await api.get<Blob>(
        "/documents/" + row.id + "/download",
        { responseType: "blob" },
      );
      const url = URL.createObjectURL(response.data);
      const anchor = window.document.createElement("a");
      anchor.href = url;
      anchor.download = row.originalName;
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setDownloadError(
        "This document could not be downloaded. Check your access and try again.",
      );
    }
  }
  const actions: GridColDef<DocumentRow> = {
    field: "actions",
    headerName: "Actions",
    sortable: false,
    width: 182,
    renderCell: ({ row }) => (
      <>
        <Button size="small" onClick={() => void download(row)}>
          Download
        </Button>
        {row.canDelete && (
          <Button
            size="small"
            color="error"
            onClick={() => {
              remove.reset();
              setSelected(row);
            }}
          >
            Delete
          </Button>
        )}
      </>
    ),
  };
  const columns: GridColDef<DocumentRow>[] = [
    {
      field: "title",
      headerName: "Document",
      minWidth: 150,
      flex: 1,
      renderCell: ({ row }) => (
        <Stack sx={{ justifyContent: "center", height: "100%", minWidth: 0 }}>
          <Typography variant="body2" noWrap>
            {row.title}
          </Typography>
          <Typography variant="caption" noWrap color="text.secondary">
            {row.originalName}
          </Typography>
        </Stack>
      ),
    },
    ...(attachment
      ? []
      : [
          {
            field: "category",
            headerName: "Category",
            width: 155,
            valueFormatter: (value: Category) => categories[value],
          },
          {
            field: "projectName",
            headerName: "Project",
            minWidth: 165,
            flex: 1,
          },
          {
            field: "resourceType",
            headerName: "Related to",
            width: 105,
            valueFormatter: (value: string | undefined) => value ?? "Project",
          },
          { field: "uploader", headerName: "Uploaded by", width: 150 },
        ]),
    ...(attachment
      ? []
      : [{ field: "mimeType", headerName: "File type", width: 135 }]),
    { field: "size", headerName: "Size", width: 84, valueFormatter: sizeLabel },
    {
      field: "createdAt",
      headerName: "Uploaded",
      width: 115,
      valueFormatter: (value: string) => new Date(value).toLocaleDateString(),
    },
    actions,
  ];
  const uploadButton = canUpload && user?.role !== "super_admin" && (
    <Button variant="contained" onClick={() => setUpload(true)}>
      {attachment ? "Add attachment" : "Upload document"}
    </Button>
  );
  return (
    <Stack spacing={2}>
      {!projectId && (
        <PageHeader
          title="Documents"
          description="Project documents and attachments"
          action={uploadButton}
        />
      )}
      {projectId && (
        <Stack
          direction="row"
          sx={{ justifyContent: "space-between", alignItems: "center", gap: 1 }}
        >
          <Typography component="h3" variant="subtitle1">
            {attachment ? "Attachments" : "Project documents"}
          </Typography>
          {uploadButton}
        </Stack>
      )}
      {!attachment && (
        <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5}>
          <TextField
            label="Search documents"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(0);
            }}
          />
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
            select
            label="Category"
            sx={{ minWidth: 180 }}
            value={category}
            onChange={(event) => {
              setCategory(event.target.value);
              setPage(0);
            }}
          >
            <MenuItem value="">All categories</MenuItem>
            {Object.entries(categories).map(([value, label]) => (
              <MenuItem key={value} value={value}>
                {label}
              </MenuItem>
            ))}
          </TextField>
        </Stack>
      )}
      {(query.error || downloadError || remove.error) && (
        <Alert severity="error">
          {downloadError || apiError(query.error ?? remove.error)}
        </Alert>
      )}
      {attachment ? (
        <Stack spacing={1}>
          {query.isFetching && <LinearProgress />}
          {query.data?.data.length === 0 && (
            <Typography variant="body2" color="text.secondary">
              No attachments yet.
            </Typography>
          )}
          {!query.error &&
            query.data?.data.map((row) => (
              <Stack
                key={row.id}
                direction="row"
                sx={{
                  alignItems: "center",
                  justifyContent: "space-between",
                  flexWrap: "wrap",
                  gap: 0.5,
                }}
              >
                <div>
                  <Typography variant="body2">{row.title}</Typography>
                  <Typography variant="caption" color="text.secondary">
                    {row.originalName} · {sizeLabel(row.size)}
                  </Typography>
                </div>
                <div>
                  <Button onClick={() => void download(row)}>Download</Button>
                  {row.canDelete && (
                    <Button
                      color="error"
                      onClick={() => {
                        remove.reset();
                        setSelected(row);
                      }}
                    >
                      Delete
                    </Button>
                  )}
                </div>
              </Stack>
            ))}
          {(query.data?.pagination.totalPages ?? 0) > 1 && (
            <Stack direction="row" spacing={1}>
              <Button disabled={page === 0} onClick={() => setPage(page - 1)}>
                Previous
              </Button>
              <Button
                disabled={page + 1 >= (query.data?.pagination.totalPages ?? 0)}
                onClick={() => setPage(page + 1)}
              >
                Next
              </Button>
            </Stack>
          )}
        </Stack>
      ) : (
        <DataGrid
          autoHeight
          disableRowSelectionOnClick
          disableColumnSorting
          rows={query.error ? [] : (query.data?.data ?? [])}
          columns={columns}
          rowCount={query.data?.pagination.total ?? 0}
          paginationMode="server"
          paginationModel={{ page, pageSize: 10 }}
          pageSizeOptions={[10]}
          onPaginationModelChange={(model) => setPage(model.page)}
          loading={query.isFetching}
        />
      )}
      {upload && (
        <UploadDialog
          projectId={params.projectId}
          attachment={attachment}
          onClose={() => setUpload(false)}
          onUploaded={() => {
            setUpload(false);
            setFeedback("Document uploaded");
          }}
        />
      )}
      {selected && (
        <ConfirmDelete
          name={selected.title}
          busy={remove.isPending}
          onCancel={() => setSelected(null)}
          onConfirm={() => remove.mutate(selected.id)}
        />
      )}
      <Snackbar
        open={!!feedback}
        autoHideDuration={3500}
        message={feedback}
        onClose={() => setFeedback("")}
      />
    </Stack>
  );
}

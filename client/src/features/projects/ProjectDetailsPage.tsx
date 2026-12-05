import { useSearchParams } from "react-router";
import {
  Alert,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  LinearProgress,
  Paper,
  Stack,
  Tab,
  Tabs,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from "@mui/material";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { lazy, Suspense, useState } from "react";
import { Link, useParams } from "react-router";
import { apiError, getData } from "../../api/client";
import { saveWork } from "../../api/project-work";
import { PageHeader } from "../../components/Controls";
import { useAuth } from "../../context/AuthContext";
import { roles } from "../../types/api";
import {
  budgetText,
  workDate,
  workLabel,
  type Person,
  type Project,
} from "../../types/work";
import { ProjectForm } from "./ProjectForm";
import { TeamPicker } from "./TeamPicker";

const ProjectFinancials = lazy(() =>
  import("../finance/FinanceWorkspace").then(({ ProjectFinancials }) => ({
    default: ProjectFinancials,
  })),
);
const DocumentsWorkspace = lazy(() =>
  import("../collaboration/DocumentsWorkspace").then(
    ({ DocumentsWorkspace }) => ({ default: DocumentsWorkspace }),
  ),
);
const ActivityWorkspace = lazy(() =>
  import("../collaboration/ActivityWorkspace").then(
    ({ ActivityWorkspace }) => ({ default: ActivityWorkspace }),
  ),
);
const ContractorInvoicesPanel = lazy(() =>
  import("../operations/ContractorsPage").then(
    ({ ContractorInvoicesPanel }) => ({ default: ContractorInvoicesPanel }),
  ),
);
const ContractorAssignmentsPanel = lazy(() =>
  import("../operations/ContractorsPage").then(
    ({ ContractorAssignmentsPanel }) => ({
      default: ContractorAssignmentsPanel,
    }),
  ),
);
const TasksWorkspace = lazy(() =>
  import("../tasks/TasksWorkspace").then(({ TasksWorkspace }) => ({
    default: TasksWorkspace,
  })),
);
const MaterialRequestsPanel = lazy(() =>
  import("../operations/InventoryPage").then(({ MaterialRequestsPanel }) => ({
    default: MaterialRequestsPanel,
  })),
);
const PhasesTab = lazy(() =>
  import("./PlanningTabs").then(({ PhasesTab }) => ({ default: PhasesTab })),
);
const MilestonesTab = lazy(() =>
  import("./PlanningTabs").then(({ MilestonesTab }) => ({
    default: MilestonesTab,
  })),
);

function TeamTab({
  projectId,
  canEdit,
}: {
  projectId: string;
  canEdit: boolean;
}) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<Person[] | null>(null);
  const key = ["projects", projectId, "team"];
  const team = useQuery({
    queryKey: key,
    queryFn: ({ signal }) =>
      getData<Person[]>(`/projects/${projectId}/team`, signal),
  });
  const save = useMutation({
    mutationFn: (people: Person[]) =>
      saveWork("patch", `/projects/${projectId}/team`, {
        teamMembers: people.map(({ id }) => id),
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["projects"] });
      setDraft(null);
    },
  });
  return (
    <Stack spacing={2}>
      {canEdit && (
        <Button
          variant="contained"
          disabled={!team.data}
          sx={{ alignSelf: "flex-start" }}
          onClick={() => {
            save.reset();
            setDraft(team.data ?? []);
          }}
        >
          Manage team
        </Button>
      )}
      {team.isPending && <LinearProgress aria-label="Loading team" />}
      {team.error && (
        <Alert
          severity="error"
          action={<Button onClick={() => void team.refetch()}>Retry</Button>}
        >
          {apiError(team.error)}
        </Alert>
      )}
      {team.data &&
        (team.data.length ? (
          <TableContainer component={Paper} variant="outlined">
            <Table size="small" aria-label="Project team">
              <TableHead>
                <TableRow>
                  <TableCell>Member</TableCell>
                  <TableCell>Role</TableCell>
                  <TableCell>Account</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {team.data.map((person) => (
                  <TableRow key={person.id}>
                    <TableCell>{person.name}</TableCell>
                    <TableCell>
                      {person.role ? roles[person.role] : "—"}
                    </TableCell>
                    <TableCell>
                      <Chip
                        size="small"
                        variant="outlined"
                        label={person.isActive ? "Active" : "Inactive"}
                      />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        ) : (
          <Alert severity="info">No team members assigned.</Alert>
        ))}
      {draft && (
        <Dialog
          open
          fullWidth
          maxWidth="sm"
          onClose={save.isPending ? undefined : () => setDraft(null)}
          aria-labelledby="team-dialog-title"
        >
          <DialogTitle id="team-dialog-title">Manage project team</DialogTitle>
          <DialogContent dividers>
            <Stack spacing={2}>
              <TeamPicker
                value={draft}
                onChange={setDraft}
                disabled={save.isPending}
              />
              {save.error && (
                <Alert severity="error">{apiError(save.error)}</Alert>
              )}
            </Stack>
          </DialogContent>
          <DialogActions>
            <Button disabled={save.isPending} onClick={() => setDraft(null)}>
              Cancel
            </Button>
            <Button
              variant="contained"
              loading={save.isPending}
              onClick={() => save.mutate(draft)}
            >
              Save team
            </Button>
          </DialogActions>
        </Dialog>
      )}
    </Stack>
  );
}

function Overview({ project }: { project: Project }) {
  const details = [
    ["Location", project.location],
    ["Status", workLabel(project.status)],
    ["Start date", workDate(project.startDate)],
    ["Expected completion", workDate(project.expectedCompletionDate)],
    ...(project.budget !== undefined
      ? [["Budget", budgetText(project.budget)]]
      : []),
    ...(project.taskCount !== undefined
      ? [
          [
            "Tasks completed",
            `${project.completedTaskCount ?? 0} of ${project.taskCount}`,
          ],
        ]
      : []),
    ...(project.milestoneCount !== undefined
      ? [["Milestones", String(project.milestoneCount)]]
      : []),
  ];
  return (
    <Paper variant="outlined" sx={{ maxWidth: 720, p: 2.5 }}>
      <Stack spacing={2}>
        {project.description && (
          <Typography variant="body2" sx={{ whiteSpace: "pre-wrap" }}>
            {project.description}
          </Typography>
        )}
        <dl className="grid gap-3 sm:grid-cols-2">
          {details.map(([label, value]) => (
            <div key={label}>
              <Typography component="dt" variant="body2" color="text.secondary">
                {label}
              </Typography>
              <Typography component="dd" variant="body1">
                {value}
              </Typography>
            </div>
          ))}
        </dl>
        {project.progress !== undefined && (
          <div>
            <Typography variant="body2" sx={{ mb: 0.5 }}>
              Project progress {project.progress}%
            </Typography>
            <LinearProgress
              variant="determinate"
              value={project.progress}
              aria-label="Project progress"
            />
          </div>
        )}
      </Stack>
    </Paper>
  );
}

export function ProjectDetailsPage() {
  const { projectId = "" } = useParams();
  const { user } = useAuth();
  const [search, setSearch] = useSearchParams();
  const [edit, setEdit] = useState(false);
  const project = useQuery({
    queryKey: ["projects", projectId],
    queryFn: ({ signal }) => getData<Project>(`/projects/${projectId}`, signal),
  });
  const admin = user?.role === "organization_admin";
  const manage = admin || user?.role === "project_manager";
  const contractor = user?.role === "contractor";
  const canSubmit = manage || user?.role === "site_engineer";

  if (project.isPending) return <LinearProgress aria-label="Loading project" />;
  if (project.isError)
    return (
      <Stack spacing={2}>
        <Alert severity="error">{apiError(project.error)}</Alert>
        <Button
          component={Link}
          to="/projects"
          sx={{ alignSelf: "flex-start" }}
        >
          Back to projects
        </Button>
      </Stack>
    );
  const record = project.data;
  const tabs = contractor
    ? ["overview", "tasks", "contractor_work", "invoices", "documents"]
    : [
        "overview",
        "phases",
        "milestones",
        "tasks",
        "team",
        "contractors",
        "material_requests",
        ...(user?.role !== "site_engineer" ? ["invoices"] : []),
        "documents",
        ...(manage || user?.role === "super_admin" ? ["financials"] : []),
        "activity",
      ];
  const requestedTab = search.get("tab") ?? "";
  const tab = tabs.includes(requestedTab) ? requestedTab : "overview";

  return (
    <>
      <Button component={Link} to="/projects" sx={{ mb: 1 }}>
        Back to projects
      </Button>
      <PageHeader
        title={record.name}
        description={record.location}
        action={
          manage && (
            <Button variant="outlined" onClick={() => setEdit(true)}>
              Edit project
            </Button>
          )
        }
      />
      <Tabs
        value={tab}
        onChange={(_event, value: string) =>
          setSearch({ tab: value }, { replace: true })
        }
        variant="scrollable"
        allowScrollButtonsMobile
        aria-label="Project details"
        sx={{ mb: 2, borderBottom: 1, borderColor: "divider" }}
      >
        {tabs.map((name) => (
          <Tab
            key={name}
            value={name}
            id={`project-tab-${name}`}
            aria-controls="project-tab-panel"
            label={workLabel(name)}
          />
        ))}
      </Tabs>
      <section
        role="tabpanel"
        id="project-tab-panel"
        aria-labelledby={`project-tab-${tab}`}
      >
        <Suspense
          fallback={<LinearProgress aria-label="Loading project tab" />}
        >
          {tab === "overview" && <Overview project={record} />}
          {tab === "phases" && !contractor && (
            <PhasesTab projectId={projectId} manage={manage} />
          )}
          {tab === "milestones" && !contractor && (
            <MilestonesTab
              projectId={projectId}
              manage={manage}
              canSubmit={canSubmit}
            />
          )}
          {tab === "tasks" && <TasksWorkspace project={record} />}
          {tab === "financials" && (manage || user?.role === "super_admin") && (
            <ProjectFinancials project={record} canManage={manage} />
          )}
          {tab === "documents" && <DocumentsWorkspace projectId={projectId} />}
          {tab === "activity" && !contractor && (
            <ActivityWorkspace projectId={projectId} />
          )}
          {tab === "invoices" && (
            <ContractorInvoicesPanel projectId={projectId} />
          )}
          {(tab === "contractors" || tab === "contractor_work") && (
            <ContractorAssignmentsPanel project={record} />
          )}
          {tab === "material_requests" && !contractor && (
            <MaterialRequestsPanel project={record} />
          )}
          {tab === "team" && !contractor && (
            <TeamTab projectId={projectId} canEdit={admin} />
          )}
        </Suspense>
      </section>
      {edit && (
        <ProjectForm
          project={record}
          canSetBudget={admin}
          onClose={() => setEdit(false)}
        />
      )}
    </>
  );
}

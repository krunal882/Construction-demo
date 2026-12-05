import {
  Alert,
  Box,
  Button,
  Chip,
  LinearProgress,
  Paper,
  Stack,
  Typography,
} from "@mui/material";
import { useQuery } from "@tanstack/react-query";
import { lazy, Suspense, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { api, apiError } from "../../api/client";
import { workList } from "../../api/project-work";
import { PageHeader } from "../../components/Controls";
import {
  OrganizationPicker,
  type OrganizationOption,
} from "../../components/OrganizationPicker";
import { useAuth } from "../../context/AuthContext";
import type { FinancialSummary } from "../../types/finance";
import {
  budgetText,
  workDate,
  workLabel,
  type TaskStatus,
} from "../../types/work";
import { ProjectPicker, type ProjectOption } from "../projects/ProjectPicker";

const BudgetComparisonChart = lazy(() =>
  import("./DashboardCharts").then(({ BudgetComparisonChart }) => ({
    default: BudgetComparisonChart,
  })),
);
const ExpenseBreakdownChart = lazy(() =>
  import("./DashboardCharts").then(({ ExpenseBreakdownChart }) => ({
    default: ExpenseBreakdownChart,
  })),
);
const TaskStatusChart = lazy(() =>
  import("./DashboardCharts").then(({ TaskStatusChart }) => ({
    default: TaskStatusChart,
  })),
);

type Dashboard = {
  metrics: {
    totalProjects: number;
    activeSites: number;
    contractors?: number;
    totalTasks: number;
    pendingTasks: number;
    delayedMilestones?: number;
    pendingMaterialRequests?: number;
    overallProgress: number;
  };
  taskStatus: { status: TaskStatus; count: number }[];
  projectProgress: { id: string; name: string; progress: number }[];
  deadlines: {
    id: string;
    projectId: string;
    projectName: string;
    title: string;
    dueDate: string;
  }[];
  financials?: {
    budgetPaise: number;
    actualExpensesPaise: number;
    outstandingInvoicesPaise: number;
    materialExpensesPaise: number;
    contractorExpensesPaise: number;
    otherExpensesPaise: number;
    projects: FinancialSummary[];
  };
  contractor?: {
    assignments: number;
    reportedProgress: number;
    agreedAmountPaise: number;
    approvedAmountPaise: number;
    paidAmountPaise: number;
    outstandingAmountPaise: number;
    invoices: { status: string; count: number }[];
  };
};
type Activity = {
  id: string;
  actorName: string;
  action: string;
  projectName?: string;
  createdAt: string;
};

const integer = new Intl.NumberFormat("en-IN");

function DashboardSection({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <Paper component="section" variant="outlined" sx={{ p: 2, minWidth: 0 }}>
      <Typography component="h2" variant="subtitle1" sx={{ mb: 1.5 }}>
        {title}
      </Typography>
      {children}
    </Paper>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return (
    <Typography variant="body2" color="text.secondary">
      {children}
    </Typography>
  );
}

function Metrics({ data }: { data: Dashboard }) {
  const { metrics, financials, contractor } = data;
  const rows: [string, string | number][] = [
    ["Projects", metrics.totalProjects],
    ["Active sites", metrics.activeSites],
    ["Pending tasks", metrics.pendingTasks],
    ["Overall task progress", metrics.overallProgress + "%"],
  ];
  if (metrics.contractors !== undefined)
    rows.push(["Contractors", metrics.contractors]);
  if (metrics.delayedMilestones !== undefined)
    rows.push(["Delayed milestones", metrics.delayedMilestones]);
  if (metrics.pendingMaterialRequests !== undefined)
    rows.push(["Pending material requests", metrics.pendingMaterialRequests]);
  if (financials)
    rows.push(
      ["Estimated budgets", budgetText(financials.budgetPaise)],
      ["Actual expenses", budgetText(financials.actualExpensesPaise)],
      ["Outstanding invoices", budgetText(financials.outstandingInvoicesPaise)],
    );
  if (contractor)
    rows.push(
      ["Work assignments", contractor.assignments],
      ["Reported assignment progress", contractor.reportedProgress + "%"],
      ["Agreed work amount", budgetText(contractor.agreedAmountPaise)],
      ["Approved invoices", budgetText(contractor.approvedAmountPaise)],
      ["Recorded payments", budgetText(contractor.paidAmountPaise)],
      ["Outstanding balance", budgetText(contractor.outstandingAmountPaise)],
    );
  return (
    <Box className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
      {rows.map(([label, value]) => (
        <Paper key={label} variant="outlined" sx={{ p: 1.75, minWidth: 0 }}>
          <Typography variant="body2" color="text.secondary">
            {label}
          </Typography>
          <Typography
            sx={{
              mt: 0.5,
              fontSize: { xs: "1.05rem", sm: "1.25rem" },
              fontWeight: 600,
              overflowWrap: "anywhere",
            }}
          >
            {typeof value === "number" ? integer.format(value) : value}
          </Typography>
        </Paper>
      ))}
    </Box>
  );
}

function FinancialCharts({
  money,
}: {
  money: NonNullable<Dashboard["financials"]>;
}) {
  const projects = money.projects;
  const overBudget = projects.filter((project) => project.overBudget);
  const chartProjects = [...projects]
    .sort(
      (a, b) =>
        Number(b.overBudget) - Number(a.overBudget) ||
        b.actualExpensesPaise - a.actualExpensesPaise,
    )
    .slice(0, 8);
  const breakdown = [
    { name: "Materials", amount: money.materialExpensesPaise },
    { name: "Contractors", amount: money.contractorExpensesPaise },
    { name: "Other", amount: money.otherExpensesPaise },
  ];
  return (
    <>
      {overBudget.length > 0 && (
        <Alert severity="warning">
          <Stack
            direction="row"
            sx={{ alignItems: "center", gap: 1, flexWrap: "wrap" }}
          >
            <Typography variant="body2" component="span">
              {overBudget.length}{" "}
              {overBudget.length === 1
                ? "project over budget"
                : "projects over budget"}
            </Typography>
            {overBudget.slice(0, 4).map((project) => (
              <Button
                size="small"
                key={project.id}
                component={Link}
                to={`/projects/${project.id}?tab=financials`}
                aria-label={project.projectName + " financials"}
              >
                {project.projectName}
              </Button>
            ))}
          </Stack>
        </Alert>
      )}
      <div className="grid gap-3 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <DashboardSection title="Budget compared with actual expenses">
          {chartProjects.length ? (
            <Suspense fallback={<LinearProgress aria-label="Loading chart" />}>
              <BudgetComparisonChart chartProjects={chartProjects} />
            </Suspense>
          ) : (
            <Empty>No projects match these filters.</Empty>
          )}
          {projects.length > chartProjects.length && (
            <Typography variant="caption" color="text.secondary">
              Showing eight projects, with overruns first. Filter by project to
              see a specific budget.
            </Typography>
          )}
        </DashboardSection>
        <DashboardSection title="Expense breakdown">
          {money.actualExpensesPaise ? (
            <Suspense fallback={<LinearProgress aria-label="Loading chart" />}>
              <ExpenseBreakdownChart breakdown={breakdown} />
            </Suspense>
          ) : (
            <Empty>No recorded expenses.</Empty>
          )}
        </DashboardSection>
      </div>
    </>
  );
}

export function DashboardPage() {
  const { user } = useAuth();
  const [organization, setOrganization] = useState<OrganizationOption | null>(
    null,
  );
  const [project, setProject] = useState<ProjectOption | null>(null);
  const filters = { organizationId: organization?._id, projectId: project?.id };
  const dashboard = useQuery({
    queryKey: ["dashboard", filters],
    queryFn: async ({ signal }) =>
      (
        await api.get<{ data: Dashboard }>("/dashboard", {
          params: filters,
          signal,
        })
      ).data.data,
  });
  const activity = useQuery({
    queryKey: ["activity", { ...filters, limit: 5 }],
    enabled: !!user && user.role !== "contractor",
    queryFn: ({ signal }) =>
      workList<Activity>("/activity-logs", { ...filters, limit: 5 }, signal),
  });
  const data = dashboard.isError ? undefined : dashboard.data;
  return (
    <Stack spacing={2}>
      <PageHeader
        title="Dashboard"
        description={
          user?.organizationName ?? "SiteTrack projects and operations"
        }
      />
      <div className="grid gap-3 sm:grid-cols-2">
        {user?.role === "super_admin" && (
          <OrganizationPicker
            value={organization}
            onChange={(value) => {
              setOrganization(value);
              setProject(null);
            }}
          />
        )}
        <ProjectPicker
          organizationId={organization?._id}
          value={project}
          onChange={setProject}
        />
      </div>
      {dashboard.isFetching && (
        <LinearProgress aria-label="Loading dashboard" />
      )}
      {dashboard.error && (
        <Alert
          severity="error"
          action={
            <Button onClick={() => void dashboard.refetch()}>Retry</Button>
          }
        >
          {apiError(dashboard.error)}
        </Alert>
      )}
      {data && (
        <>
          <Metrics data={data} />
          {data.financials && <FinancialCharts money={data.financials} />}
          <div className="grid gap-3 lg:grid-cols-2">
            <DashboardSection title="Task status distribution">
              {data.metrics.totalTasks ? (
                <Suspense
                  fallback={<LinearProgress aria-label="Loading chart" />}
                >
                  <TaskStatusChart taskStatus={data.taskStatus} />
                </Suspense>
              ) : (
                <Empty>No tasks match these filters.</Empty>
              )}
            </DashboardSection>
            <DashboardSection title="Project progress">
              {data.projectProgress.length ? (
                <Stack
                  spacing={1.25}
                  sx={{ maxHeight: 230, overflowY: "auto" }}
                >
                  {data.projectProgress.map((item) => (
                    <div key={item.id}>
                      <Stack
                        direction="row"
                        sx={{
                          justifyContent: "space-between",
                          alignItems: "center",
                          gap: 1,
                        }}
                      >
                        <Button
                          size="small"
                          component={Link}
                          to={"/projects/" + item.id}
                        >
                          {item.name}
                        </Button>
                        <Typography variant="caption">
                          {item.progress}%
                        </Typography>
                      </Stack>
                      <LinearProgress
                        variant="determinate"
                        value={item.progress}
                        aria-label={item.name + " progress"}
                      />
                    </div>
                  ))}
                </Stack>
              ) : (
                <Empty>No projects match these filters.</Empty>
              )}
            </DashboardSection>
            <DashboardSection title="Upcoming task deadlines">
              {data.deadlines.length ? (
                <Stack spacing={0.5}>
                  {data.deadlines.map((item) => (
                    <Stack
                      key={item.id}
                      direction="row"
                      sx={{
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: 1,
                      }}
                    >
                      <div>
                        <Button
                          size="small"
                          component={Link}
                          to={`/projects/${item.projectId}?tab=tasks&taskId=${item.id}`}
                        >
                          {item.title}
                        </Button>
                        <Typography
                          variant="caption"
                          color="text.secondary"
                          sx={{ display: "block", pl: 0.75 }}
                        >
                          {item.projectName}
                        </Typography>
                      </div>
                      <Typography variant="caption">
                        {workDate(item.dueDate)}
                      </Typography>
                    </Stack>
                  ))}
                </Stack>
              ) : (
                <Empty>No upcoming tasks.</Empty>
              )}
            </DashboardSection>
            {data.contractor ? (
              <DashboardSection title="Your invoices">
                {data.contractor.invoices.length ? (
                  <Stack direction="row" sx={{ flexWrap: "wrap", gap: 1 }}>
                    {data.contractor.invoices.map((invoice) => (
                      <Chip
                        key={invoice.status}
                        variant="outlined"
                        label={workLabel(invoice.status) + " " + invoice.count}
                      />
                    ))}
                  </Stack>
                ) : (
                  <Empty>No invoices match these filters.</Empty>
                )}
                <Button
                  component={Link}
                  to={
                    project
                      ? `/projects/${project.id}?tab=invoices`
                      : "/contractors"
                  }
                  sx={{ mt: 1 }}
                >
                  View contractor work
                </Button>
              </DashboardSection>
            ) : (
              <DashboardSection title="Recent activity">
                {activity.error && (
                  <Alert severity="error">{apiError(activity.error)}</Alert>
                )}
                {activity.isPending ? (
                  <LinearProgress />
                ) : (
                  !activity.error &&
                  (activity.data?.data.length ? (
                    <Stack spacing={1}>
                      {activity.data.data.map((item) => (
                        <Typography key={item.id} variant="body2">
                          {item.actorName} ·{" "}
                          {workLabel(item.action.replace(".", " "))}
                          {item.projectName ? " · " + item.projectName : ""}
                        </Typography>
                      ))}
                    </Stack>
                  ) : (
                    <Empty>No activity matches these filters.</Empty>
                  ))
                )}
              </DashboardSection>
            )}
          </div>
        </>
      )}
    </Stack>
  );
}

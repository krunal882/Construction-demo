import { Alert, Button, CircularProgress, Paper } from "@mui/material";
import { lazy, Suspense } from "react";
import { Link, Navigate, Outlet, Route, Routes } from "react-router";
import { useAuth } from "./context/AuthContext";
import { LoginPage } from "./pages/LoginPage";
import type { Role } from "./types/api";

const AppLayout = lazy(() =>
  import("./layouts/AppLayout").then(({ AppLayout }) => ({
    default: AppLayout,
  })),
);

const NotificationsPage = lazy(() =>
  import("./features/collaboration/Notifications").then(
    ({ NotificationsPage }) => ({ default: NotificationsPage }),
  ),
);
const ProfilePage = lazy(() =>
  import("./pages/AccountPages").then(({ ProfilePage }) => ({
    default: ProfilePage,
  })),
);
const OrganizationsPage = lazy(() =>
  import("./pages/OrganizationsPage").then((module) => ({
    default: module.OrganizationsPage,
  })),
);
const OrganizationSettingsPage = lazy(() =>
  import("./pages/OrganizationsPage").then((module) => ({
    default: module.OrganizationSettingsPage,
  })),
);
const UsersPage = lazy(() =>
  import("./pages/UsersPage").then((module) => ({ default: module.UsersPage })),
);
const ProjectsPage = lazy(() =>
  import("./features/projects/ProjectsPage").then(({ ProjectsPage }) => ({
    default: ProjectsPage,
  })),
);
const ProjectDetailsPage = lazy(() =>
  import("./features/projects/ProjectDetailsPage").then(
    ({ ProjectDetailsPage }) => ({ default: ProjectDetailsPage }),
  ),
);
const TasksPage = lazy(() =>
  import("./features/tasks/TasksWorkspace").then(({ TasksPage }) => ({
    default: TasksPage,
  })),
);
const ContractorsPage = lazy(() =>
  import("./features/operations/ContractorsPage").then(
    ({ ContractorsPage }) => ({ default: ContractorsPage }),
  ),
);
const ContractorDetailsPage = lazy(() =>
  import("./features/operations/ContractorsPage").then(
    ({ ContractorDetailsPage }) => ({ default: ContractorDetailsPage }),
  ),
);
const InventoryPage = lazy(() =>
  import("./features/operations/InventoryPage").then(({ InventoryPage }) => ({
    default: InventoryPage,
  })),
);
const ApprovalsPage = lazy(() =>
  import("./features/operations/ApprovalsPage").then(({ ApprovalsPage }) => ({
    default: ApprovalsPage,
  })),
);

const DocumentsPage = lazy(() =>
  import("./features/collaboration/DocumentsWorkspace").then((module) => ({
    default: module.DocumentsWorkspace,
  })),
);
const ActivityPage = lazy(() =>
  import("./features/collaboration/ActivityWorkspace").then((module) => ({
    default: module.ActivityWorkspace,
  })),
);

const DashboardPage = lazy(() =>
  import("./features/finance/DashboardPage").then(({ DashboardPage }) => ({
    default: DashboardPage,
  })),
);
const FinanceWorkspace = lazy(() =>
  import("./features/finance/FinanceWorkspace").then(
    ({ FinanceWorkspace }) => ({ default: FinanceWorkspace }),
  ),
);

function RequireSession({ roles }: { roles?: Role[] }) {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  if (roles && !roles.includes(user.role)) {
    return (
      <div className="space-y-3">
        <Alert severity="error">
          You do not have permission to view this page.
        </Alert>
        <Link className="text-sm font-semibold text-blue-700 underline" to="/">
          Back to dashboard
        </Link>
      </div>
    );
  }
  return <Outlet />;
}

export default function App() {
  const { loading, sessionError, restore } = useAuth();
  if (loading || sessionError) {
    return (
      <main className="grid min-h-dvh place-items-center p-4">
        <Paper variant="outlined" sx={{ p: 2.5, display: "grid", gap: 1.5 }}>
          {sessionError ? (
            <>
              <Alert severity="error">{sessionError}</Alert>
              <Button onClick={restore}>Try again</Button>
            </>
          ) : (
            <CircularProgress size={24} aria-label="Checking your session" />
          )}
        </Paper>
      </main>
    );
  }

  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route element={<RequireSession />}>
        <Route
          element={
            <Suspense
              fallback={
                <main className="grid min-h-dvh place-items-center">
                  <CircularProgress size={24} aria-label="Loading workspace" />
                </main>
              }
            >
              <AppLayout />
            </Suspense>
          }
        >
          <Route index element={<DashboardPage />} />
          <Route path="projects" element={<ProjectsPage />} />
          <Route path="projects/:projectId" element={<ProjectDetailsPage />} />
          <Route path="tasks" element={<TasksPage />} />
          <Route path="documents" element={<DocumentsPage />} />
          <Route path="notifications" element={<NotificationsPage />} />
          <Route path="contractors" element={<ContractorsPage />} />
          <Route
            path="contractors/:contractorId"
            element={<ContractorDetailsPage />}
          />
          <Route
            element={
              <RequireSession
                roles={[
                  "super_admin",
                  "organization_admin",
                  "project_manager",
                  "site_engineer",
                ]}
              />
            }
          >
            <Route path="inventory" element={<InventoryPage />} />
            <Route path="approvals" element={<ApprovalsPage />} />
            <Route path="activity" element={<ActivityPage />} />
          </Route>
          <Route
            element={
              <RequireSession
                roles={["super_admin", "organization_admin", "project_manager"]}
              />
            }
          >
            <Route path="expenses" element={<FinanceWorkspace />} />
          </Route>
          <Route path="profile" element={<ProfilePage />} />
          <Route element={<RequireSession roles={["super_admin"]} />}>
            <Route path="organizations" element={<OrganizationsPage />} />
          </Route>
          <Route
            element={
              <RequireSession roles={["super_admin", "organization_admin"]} />
            }
          >
            <Route path="users" element={<UsersPage />} />
          </Route>
          <Route element={<RequireSession roles={["organization_admin"]} />}>
            <Route
              path="organization-settings"
              element={<OrganizationSettingsPage />}
            />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Route>
    </Routes>
  );
}

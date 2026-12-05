import { Link, Navigate, Outlet, Route, Routes } from "react-router";
import { Button, Feedback } from "./components/Controls";
import { useAuth } from "./context/AuthContext";
import { AppLayout } from "./layouts/AppLayout";
import { DashboardPage, ProfilePage } from "./pages/AccountPages";
import { LoginPage } from "./pages/LoginPage";
import {
  OrganizationsPage,
  OrganizationSettingsPage,
} from "./pages/OrganizationsPage";
import { UsersPage } from "./pages/UsersPage";
import type { Role } from "./types/api";

function RequireSession({ roles }: { roles?: Role[] }) {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  if (roles && !roles.includes(user.role)) {
    return (
      <div className="space-y-3">
        <Feedback error>You do not have permission to view this page.</Feedback>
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
        <div className="card grid gap-3 p-5">
          <Feedback error={Boolean(sessionError)}>
            {sessionError || "Checking your session…"}
          </Feedback>
          {sessionError && <Button onClick={restore}>Try again</Button>}
        </div>
      </main>
    );
  }

  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route element={<RequireSession />}>
        <Route element={<AppLayout />}>
          <Route index element={<DashboardPage />} />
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

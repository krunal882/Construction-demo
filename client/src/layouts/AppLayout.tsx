import { NotificationBell } from "../features/collaboration/Notifications";
import { useLiveUpdates } from "../features/collaboration/useLiveUpdates";
import {
  Alert,
  AppBar,
  Button,
  Chip,
  Snackbar,
  LinearProgress,
  Drawer,
  IconButton,
  Toolbar,
  useMediaQuery,
} from "@mui/material";
import {
  Building2,
  Files,
  Wallet,
  Activity,
  Boxes,
  ClipboardCheck,
  HardHat,
  ClipboardList,
  CircleUserRound,
  LayoutDashboard,
  FolderKanban,
  LogOut,
  Menu,
  Settings,
  UsersRound,
  X,
} from "lucide-react";
import { Suspense, useState } from "react";
import { NavLink, Outlet } from "react-router";
import { apiError } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { roles } from "../types/api";

export function AppLayout() {
  const { user, logout } = useAuth();
  const live = useLiveUpdates();
  const [open, setOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState("");
  const desktop = useMediaQuery("(min-width: 768px)");
  if (!user) return null;

  const links = [
    { to: "/", label: "Dashboard", icon: LayoutDashboard },
    { to: "/projects", label: "Projects", icon: FolderKanban },
    { to: "/tasks", label: "Tasks", icon: ClipboardList },
    { to: "/documents", label: "Documents", icon: Files },
    ...(["super_admin", "organization_admin", "project_manager"].includes(
      user.role,
    )
      ? [{ to: "/expenses", label: "Expenses", icon: Wallet }]
      : []),
    {
      to: "/contractors",
      label: user.role === "contractor" ? "My contractor work" : "Contractors",
      icon: HardHat,
    },
    ...(user.role !== "contractor"
      ? [
          { to: "/inventory", label: "Inventory", icon: Boxes },
          { to: "/approvals", label: "Approvals", icon: ClipboardCheck },
          { to: "/activity", label: "Activity", icon: Activity },
        ]
      : []),
    ...(user.role === "super_admin"
      ? [{ to: "/organizations", label: "Organizations", icon: Building2 }]
      : []),
    ...(user.role === "super_admin" || user.role === "organization_admin"
      ? [{ to: "/users", label: "Users", icon: UsersRound }]
      : []),
    ...(user.role === "organization_admin"
      ? [
          {
            to: "/organization-settings",
            label: "Organization settings",
            icon: Settings,
          },
        ]
      : []),
    { to: "/profile", label: "Profile", icon: CircleUserRound },
  ];

  async function signOut() {
    setSigningOut(true);
    setError("");
    try {
      await logout();
    } catch (issue) {
      setError(apiError(issue));
      setSigningOut(false);
    }
  }

  function navigation(mobile: boolean) {
    return (
      <>
        <div className="flex items-center gap-3 border-b border-slate-800 px-5 py-4">
          <Building2 aria-hidden size={22} className="text-blue-300" />
          <span className="text-lg font-semibold tracking-tight">
            SiteTrack
          </span>
          {mobile && (
            <IconButton
              aria-label="Close navigation"
              color="inherit"
              size="small"
              sx={{ ml: "auto" }}
              onClick={() => setOpen(false)}
            >
              <X size={18} />
            </IconButton>
          )}
        </div>
        {user?.organizationName && (
          <p className="px-5 pt-4 text-xs text-slate-300">
            {user.organizationName}
          </p>
        )}
        <nav aria-label="Main" className="grid gap-1 p-3">
          {links.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              end
              onClick={() => setOpen(false)}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-md px-3 py-2.5 text-sm focus-visible:outline-blue-300 ${isActive ? "bg-blue-700 font-medium text-white" : "text-slate-300 hover:bg-slate-800 hover:text-white"}`
              }
            >
              <Icon size={17} aria-hidden />
              {label}
            </NavLink>
          ))}
        </nav>
      </>
    );
  }

  return (
    <div className="min-h-dvh md:grid md:grid-cols-[15rem_minmax(0,1fr)]">
      <aside
        aria-label="Site navigation"
        className="hidden bg-slate-900 text-white md:sticky md:top-0 md:block md:h-dvh md:overflow-y-auto"
      >
        {navigation(false)}
      </aside>
      <Drawer
        open={open && !desktop}
        onClose={() => setOpen(false)}
        slotProps={{
          paper: {
            id: "mobile-navigation",
            "aria-label": "Site navigation",
            sx: {
              width: 240,
              bgcolor: "#0f172a",
              color: "white",
            },
          },
        }}
      >
        {navigation(true)}
      </Drawer>
      <Snackbar
        open={live.notice}
        autoHideDuration={4000}
        message="New notification"
        onClose={live.dismissNotice}
      />
      <div className="min-w-0">
        <AppBar
          component="header"
          position="static"
          color="inherit"
          elevation={0}
          sx={{
            bgcolor: "background.paper",
            borderBottom: 1,
            borderColor: "divider",
          }}
        >
          <Toolbar
            disableGutters
            className="justify-between gap-3 px-4 sm:px-6 lg:px-8"
          >
            <div className="flex items-center gap-2 md:invisible">
              <IconButton
                aria-label="Open navigation"
                aria-expanded={open}
                aria-controls={open ? "mobile-navigation" : undefined}
                size="small"
                onClick={() => setOpen(true)}
              >
                <Menu size={20} />
              </IconButton>
              <span className="hidden font-semibold min-[420px]:inline">
                SiteTrack
              </span>
            </div>
            <div className="flex min-w-0 items-center gap-3">
              <Chip
                size="small"
                label={live.status}
                variant="outlined"
                color={live.status === "Connected" ? "success" : "default"}
              />
              <NotificationBell />
              <div className="hidden min-w-0 text-right sm:block">
                <p className="truncate text-sm font-medium">{user.name}</p>
                <p className="text-xs text-slate-600">{roles[user.role]}</p>
              </div>
              <Button
                variant="outlined"
                onClick={signOut}
                loading={signingOut}
                aria-label={signingOut ? "Signing out" : "Sign out"}
                title="Sign out"
              >
                <LogOut size={15} aria-hidden />
                <span className="ml-1.5 hidden sm:inline">Sign out</span>
              </Button>
            </div>
          </Toolbar>
        </AppBar>
        <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
          {error && (
            <Alert severity="error" sx={{ mb: 2 }}>
              {error}
            </Alert>
          )}
          <Suspense fallback={<LinearProgress aria-label="Loading page" />}>
            <Outlet />
          </Suspense>
        </main>
      </div>
    </div>
  );
}

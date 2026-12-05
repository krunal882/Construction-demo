import {
  Building2,
  CircleUserRound,
  LayoutDashboard,
  LogOut,
  Menu,
  Settings,
  UsersRound,
  X,
} from "lucide-react";
import { useState } from "react";
import { NavLink, Outlet } from "react-router";
import { apiError } from "../api/client";
import { Button, Feedback } from "../components/Controls";
import { useAuth } from "../context/AuthContext";
import { roles } from "../types/api";

export function AppLayout() {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState("");
  if (!user) return null;

  const links = [
    { to: "/", label: "Dashboard", icon: LayoutDashboard },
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

  return (
    <div className="min-h-dvh md:grid md:grid-cols-[15rem_minmax(0,1fr)]">
      <aside
        id="site-navigation"
        aria-label="Site navigation"
        className={`${open ? "block" : "hidden"} bg-slate-900 text-white md:sticky md:top-0 md:block md:h-dvh md:overflow-y-auto`}
      >
        <div className="flex items-center gap-3 border-b border-slate-800 px-5 py-5">
          <Building2 aria-hidden size={22} className="text-blue-300" />
          <span className="text-lg font-semibold tracking-tight">
            SiteTrack
          </span>
        </div>
        {user.organizationName && (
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
      </aside>
      <div>
        <header className="flex min-h-16 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-2 sm:px-6 lg:px-8">
          <div className="flex items-center gap-2 md:invisible">
            <Button
              aria-label={open ? "Close navigation" : "Open navigation"}
              aria-expanded={open}
              aria-controls="site-navigation"
              onClick={() => setOpen(!open)}
            >
              {open ? <X size={17} /> : <Menu size={17} />}
            </Button>
            <span className="hidden font-semibold min-[420px]:inline">
              SiteTrack
            </span>
          </div>
          <div className="flex min-w-0 items-center gap-3">
            <div className="min-w-0 text-right">
              <p className="truncate text-sm font-medium">{user.name}</p>
              <p className="text-xs text-slate-600">{roles[user.role]}</p>
            </div>
            <Button
              onClick={signOut}
              disabled={signingOut}
              aria-label={signingOut ? "Signing out" : "Sign out"}
              title="Sign out"
            >
              <LogOut size={15} aria-hidden />
              <span className="hidden sm:inline">
                {signingOut ? "Signing out…" : "Sign out"}
              </span>
            </Button>
          </div>
        </header>
        <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
          {error && (
            <div className="mb-4">
              <Feedback error>{error}</Feedback>
            </div>
          )}
          <Outlet />
        </main>
      </div>
    </div>
  );
}

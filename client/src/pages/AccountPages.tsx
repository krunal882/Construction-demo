import { Paper } from "@mui/material";
import { PageHeader } from "../components/Controls";
import { useAuth } from "../context/AuthContext";
import { roles } from "../types/api";

function Details({ rows }: { rows: [string, string][] }) {
  return (
    <dl className="divide-y divide-slate-100">
      {rows.map(([label, value]) => (
        <div
          key={label}
          className="grid gap-1 py-3 text-sm sm:grid-cols-[10rem_1fr]"
        >
          <dt className="font-medium text-slate-600">{label}</dt>
          <dd className="wrap-break-word">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function DashboardPage() {
  const { user } = useAuth();
  if (!user) return null;
  return (
    <>
      <PageHeader
        title={`Welcome, ${user.name}`}
        description="SiteTrack is a construction management platform for teams working across sites and organizations."
      />
      <Paper
        component="section"
        variant="outlined"
        sx={{ maxWidth: 672, px: 2.5, py: 1.5 }}
      >
        <Details
          rows={[
            ["Role", roles[user.role]],
            ...(user.organizationName
              ? [["Organization", user.organizationName] as [string, string]]
              : []),
          ]}
        />
      </Paper>
    </>
  );
}

export function ProfilePage() {
  const { user } = useAuth();
  if (!user) return null;
  return (
    <>
      <PageHeader
        title="Profile"
        description="View your SiteTrack account details."
      />
      <Paper
        component="section"
        variant="outlined"
        sx={{ maxWidth: 672, px: 2.5, py: 1.5 }}
      >
        <Details
          rows={[
            ["Name", user.name],
            ["Email", user.email],
            ["Role", roles[user.role]],
            ["Organization", user.organizationName || "—"],
            ["Phone", user.phone || "—"],
          ]}
        />
      </Paper>
    </>
  );
}

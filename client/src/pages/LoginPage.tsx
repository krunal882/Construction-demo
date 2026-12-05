import { Building2, Eye, EyeOff } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Navigate } from "react-router";
import { apiError } from "../api/client";
import { Button, Feedback } from "../components/Controls";
import { useAuth } from "../context/AuthContext";

export function LoginPage() {
  const { login, user } = useAuth();
  const [visible, setVisible] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  if (user) return <Navigate to="/" replace />;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setPending(true);
    setError("");
    try {
      await login(
        String(fields.get("email")).trim(),
        String(fields.get("password")),
      );
    } catch (issue) {
      setError(apiError(issue));
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="grid min-h-dvh place-items-center p-4">
      <section
        className="card w-full max-w-sm p-6 sm:p-8"
        aria-labelledby="login-title"
      >
        <div className="mb-6">
          <div className="mb-3 inline-flex rounded-md bg-blue-50 p-2.5 text-blue-700">
            <Building2 size={23} aria-hidden />
          </div>
          <h1
            id="login-title"
            className="text-2xl font-semibold tracking-tight"
          >
            SiteTrack
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Construction Management Platform
          </p>
        </div>
        <form className="grid gap-4" onSubmit={submit}>
          <label className="label">
            Email
            <input
              className="field"
              name="email"
              type="email"
              autoComplete="username"
              required
              maxLength={254}
              placeholder="name@example.com"
            />
          </label>
          <label className="label" htmlFor="login-password">
            Password
          </label>
          <div className="relative -mt-2.5">
            <input
              className="field pr-11"
              id="login-password"
              name="password"
              type={visible ? "text" : "password"}
              autoComplete="current-password"
              required
              maxLength={72}
            />
            <button
              type="button"
              className="absolute inset-y-1 right-1 rounded px-2 text-slate-600 hover:bg-slate-100"
              aria-label={visible ? "Hide password" : "Show password"}
              onClick={() => setVisible(!visible)}
            >
              {visible ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </div>
          {error && <Feedback error>{error}</Feedback>}
          <Button type="submit" variant="primary" disabled={pending}>
            {pending ? "Signing in…" : "Sign in"}
          </Button>
        </form>
      </section>
    </main>
  );
}

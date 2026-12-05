import {
  Alert,
  Button,
  IconButton,
  InputAdornment,
  Paper,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { Building2, Eye, EyeOff } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Navigate } from "react-router";
import { apiError } from "../api/client";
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
      <Paper
        component="section"
        variant="outlined"
        aria-labelledby="login-title"
        sx={{ width: "100%", maxWidth: 384, p: { xs: 3, sm: 4 } }}
      >
        <div className="mb-6">
          <div className="mb-3 inline-flex rounded-md bg-blue-50 p-2.5 text-blue-700">
            <Building2 size={23} aria-hidden />
          </div>
          <Typography
            id="login-title"
            component="h1"
            variant="h5"
            sx={{ fontWeight: 600 }}
          >
            SiteTrack
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
            Construction Management Platform
          </Typography>
        </div>
        <Stack component="form" spacing={2} onSubmit={submit}>
          <TextField
            id="login-email"
            label="Email"
            name="email"
            type="email"
            autoComplete="username"
            required
            slotProps={{ htmlInput: { maxLength: 254 } }}
          />
          <TextField
            id="login-password"
            label="Password"
            name="password"
            type={visible ? "text" : "password"}
            autoComplete="current-password"
            required
            slotProps={{
              htmlInput: { maxLength: 72 },
              input: {
                endAdornment: (
                  <InputAdornment position="end">
                    <IconButton
                      edge="end"
                      size="small"
                      aria-label={visible ? "Hide password" : "Show password"}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => setVisible(!visible)}
                    >
                      {visible ? <EyeOff size={18} /> : <Eye size={18} />}
                    </IconButton>
                  </InputAdornment>
                ),
              },
            }}
          />
          {error && <Alert severity="error">{error}</Alert>}
          <Button type="submit" variant="contained" loading={pending}>
            Sign in
          </Button>
        </Stack>
      </Paper>
    </main>
  );
}

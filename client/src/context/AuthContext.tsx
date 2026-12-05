import { useQueryClient } from "@tanstack/react-query";
import axios from "axios";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { api, apiError, getData } from "../api/client";
import type { Success, User } from "../types/api";

type Auth = {
  user: User | null;
  loading: boolean;
  sessionError: string;
  restore: () => void;
  clearSession: () => void;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  updateUser: (user: User) => void;
};

const AuthContext = createContext<Auth | null>(null);
const sessionChanged = "session-changed";

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [sessionError, setSessionError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const sessionChannel = useRef<BroadcastChannel | null>(null);

  const clearSession = useCallback(() => {
    setUser(null);
    queryClient.clear();
  }, [queryClient]);

  const restore = useCallback(() => {
    clearSession();
    setSessionError("");
    setLoading(true);
    setAttempt((previous) => previous + 1);
  }, [clearSession]);

  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const channel = new BroadcastChannel("sitetrack-session");
    sessionChannel.current = channel;
    channel.onmessage = (event) => {
      if (event.data === sessionChanged) restore();
    };
    return () => {
      sessionChannel.current = null;
      channel.close();
    };
  }, [restore]);

  useEffect(() => {
    const interceptor = api.interceptors.response.use(
      undefined,
      (error: unknown) => {
        if (
          axios.isAxiosError(error) &&
          error.response?.status === 401 &&
          error.config?.url !== "/auth/login" &&
          error.config?.url !== "/auth/me"
        ) {
          clearSession();
        }
        return Promise.reject(error);
      },
    );
    return () => api.interceptors.response.eject(interceptor);
  }, [clearSession]);

  useEffect(() => {
    const controller = new AbortController();
    getData<User>("/auth/me", controller.signal)
      .then((current) => {
        if (!controller.signal.aborted) setUser(current);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        clearSession();
        if (!axios.isAxiosError(error) || error.response?.status !== 401)
          setSessionError(apiError(error));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [attempt, clearSession]);

  async function login(email: string, password: string) {
    const { data } = await api.post<Success<User>>("/auth/login", {
      email,
      password,
    });
    queryClient.clear();
    setUser(data.data);
    sessionChannel.current?.postMessage(sessionChanged);
  }

  async function logout() {
    await api.post("/auth/logout");
    clearSession();
    sessionChannel.current?.postMessage(sessionChanged);
  }

  const updateUser = useCallback((updated: User) => {
    setUser((current) => (current?.id === updated.id ? updated : current));
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        sessionError,
        restore,
        clearSession,
        login,
        logout,
        updateUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const auth = useContext(AuthContext);
  if (!auth) throw new Error("AuthProvider is required");
  return auth;
}

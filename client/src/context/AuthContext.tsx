import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import axios, { type InternalAxiosRequestConfig } from "axios";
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

function createQueryClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 15000 } },
  });
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [queryClient, setQueryClient] = useState(createQueryClient);
  const activeQueryClient = useRef(queryClient);
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [sessionError, setSessionError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const sessionChannel = useRef<BroadcastChannel | null>(null);
  const sessionGeneration = useRef(0);

  const resetSessionData = useCallback(() => {
    sessionGeneration.current += 1;
    // Pending mutations still hold the old client after its cache is cleared.
    const previousClient = activeQueryClient.current;
    const nextClient = createQueryClient();
    activeQueryClient.current = nextClient;
    setQueryClient(nextClient);
    previousClient.clear();
  }, []);

  const clearSession = useCallback(() => {
    resetSessionData();
    setUser(null);
    setLoading(false);
  }, [resetSessionData]);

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
    // A response can arrive after a different account takes over this tab.
    const requestGenerations = new WeakMap<
      InternalAxiosRequestConfig,
      number
    >();
    const requestInterceptor = api.interceptors.request.use(
      (request) => {
        requestGenerations.set(request, sessionGeneration.current);
        return request;
      },
      undefined,
      { synchronous: true },
    );
    const responseInterceptor = api.interceptors.response.use(
      undefined,
      (error: unknown) => {
        if (
          axios.isAxiosError(error) &&
          error.response?.status === 401 &&
          error.config &&
          requestGenerations.get(error.config) === sessionGeneration.current &&
          error.config.url !== "/auth/login" &&
          error.config.url !== "/auth/me"
        ) {
          clearSession();
        }
        return Promise.reject(error);
      },
    );
    return () => {
      api.interceptors.request.eject(requestInterceptor);
      api.interceptors.response.eject(responseInterceptor);
    };
  }, [clearSession]);

  useEffect(() => {
    const controller = new AbortController();
    const generation = sessionGeneration.current;
    const isCurrent = () =>
      !controller.signal.aborted && generation === sessionGeneration.current;
    getData<User>("/auth/me", controller.signal)
      .then((current) => {
        if (!isCurrent()) return;
        setUser(current);
        setLoading(false);
      })
      .catch((error: unknown) => {
        if (!isCurrent()) return;
        clearSession();
        if (!axios.isAxiosError(error) || error.response?.status !== 401)
          setSessionError(apiError(error));
      });
    return () => controller.abort();
  }, [attempt, clearSession]);

  async function login(email: string, password: string) {
    const { data } = await api.post<Success<User>>("/auth/login", {
      email,
      password,
    });
    resetSessionData();
    setSessionError("");
    setUser(data.data);
    setLoading(false);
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
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const auth = useContext(AuthContext);
  if (!auth) throw new Error("AuthProvider is required");
  return auth;
}

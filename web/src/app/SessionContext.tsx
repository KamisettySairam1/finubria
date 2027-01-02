import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  fetchCsrfToken,
  fetchSession,
  login as loginRequest,
  loginWithGoogle as loginWithGoogleRequest,
  logout as logoutRequest,
  register as registerRequest,
  type AuthenticatedUser,
  type Credentials,
  type RegistrationDetails,
} from "../features/authentication/api";
import { ApiError } from "../shared/api";
import { clearAuthToken, getAuthToken, setAuthToken } from "../shared/authToken";
import { setActiveLocalePrefs } from "../shared/formatters";
import { clearSwrCache } from "../shared/swrCache";

type SessionContextValue = {
  user: AuthenticatedUser | null;
  csrfToken: string;
  loading: boolean;
  error: string | null;
  login: (credentials: Credentials) => Promise<AuthenticatedUser>;
  loginWithGoogle: (credential: string, replaceOldest?: boolean) => Promise<AuthenticatedUser>;
  register: (details: RegistrationDetails) => Promise<AuthenticatedUser>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
  updateUser: (patch: Partial<AuthenticatedUser>) => void;
};

const SessionContext = createContext<SessionContextValue | null>(null);
const CACHED_USER_KEY = "app-cached-session-v1";

function readCachedUser(): AuthenticatedUser | null {
  try {
    const raw = window.localStorage.getItem(CACHED_USER_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AuthenticatedUser;
    if (parsed && parsed.authenticated === true && typeof parsed.username === "string") {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function writeCachedUser(user: AuthenticatedUser | null) {
  try {
    if (!user) {
      window.localStorage.removeItem(CACHED_USER_KEY);
      return;
    }
    const slim: AuthenticatedUser = {
      authenticated: true,
      display_id: user.display_id,
      username: user.username,
      display_name: user.display_name,
      auth_provider: user.auth_provider,
      has_password: user.has_password,
      avatar_url: user.avatar_url,
      preferred_currency: user.preferred_currency,
      preferred_timezone: user.preferred_timezone,
      preferred_language: user.preferred_language,
      accepted_terms_version: user.accepted_terms_version,
      accepted_terms_at: user.accepted_terms_at,
      email_verified: user.email_verified,
      kyc_status: user.kyc_status,
      digilocker_verified: user.digilocker_verified,
      profile_completion: user.profile_completion,
    };
    window.localStorage.setItem(CACHED_USER_KEY, JSON.stringify(slim));
  } catch {
    // Ignore storage quota/privacy errors
  }
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const initialCached = useRef<AuthenticatedUser | null>(readCachedUser());
  const [user, setUser] = useState<AuthenticatedUser | null>(initialCached.current);
  const [csrfToken, setCsrfToken] = useState("");
  // If we have a cached user snapshot, render the app shell instantaneously (0ms)
  // while verifying the session silently in the background!
  const [loading, setLoading] = useState(initialCached.current === null);
  const [error, setError] = useState<string | null>(null);
  const userFingerprintRef = useRef<string>(
    initialCached.current ? JSON.stringify(initialCached.current) : "",
  );
  const lastSyncAtRef = useRef<number>(0);
  const syncInFlightRef = useRef<boolean>(false);

  const applySession = useCallback((session: AuthenticatedUser) => {
    setActiveLocalePrefs(session.preferred_currency, session.preferred_timezone);
    if (session.auth_token) {
      setAuthToken(session.auth_token);
    }
    const nextFingerprint = JSON.stringify({
      ...session,
      auth_token: undefined,
      account_recovered: undefined,
      recovered_message: undefined,
    });
    writeCachedUser(session);
    if (nextFingerprint !== userFingerprintRef.current) {
      userFingerprintRef.current = nextFingerprint;
      setUser(session);
    }
  }, []);

  const updateUser = useCallback((patch: Partial<AuthenticatedUser>) => {
    setUser((curr) => {
      if (!curr) return curr;
      const merged = { ...curr, ...patch };
      writeCachedUser(merged);
      userFingerprintRef.current = JSON.stringify({
        ...merged,
        account_recovered: undefined,
        recovered_message: undefined,
      });
      return merged;
    });
  }, []);

  async function refresh() {
    const [csrf, session] = await Promise.all([
      fetchCsrfToken(),
      fetchSession(),
    ]);
    setCsrfToken(csrf);
    if (session.authenticated) {
      applySession(session);
    } else {
      userFingerprintRef.current = "";
      writeCachedUser(null);
      clearAuthToken();
      setUser(null);
      if (session.session_end_message) {
        setError(session.session_end_message);
      }
    }
  }

  useEffect(() => {
    let active = true;
    // Fetch session & CSRF concurrently; unlock the UI as soon as session resolves
    // so users don't stare at a loader if CSRF finishes slightly later.
    void fetchCsrfToken()
      .then((csrf) => {
        if (active) setCsrfToken(csrf);
      })
      .catch(() => {
        // CSRF will be retried on first mutation via authenticate()
      });

    const loadInitialSession = async (attempt = 0) => {
      try {
        const session = await fetchSession();
        if (!active) return;
        if (session.authenticated) {
          applySession(session);
        } else {
          userFingerprintRef.current = "";
          writeCachedUser(null);
          clearAuthToken();
          setUser(null);
          if (session.session_end_message) {
            setError(session.session_end_message);
          }
        }
        lastSyncAtRef.current = Date.now();
        setLoading(false);
      } catch (err: unknown) {
        if (!active) return;
        // One calm automatic retry handles Render Free cold-start hiccups without forcing F5
        if (attempt === 0) {
          window.setTimeout(() => {
            if (active) void loadInitialSession(1);
          }, 1500);
          return;
        }
        setError(err instanceof Error ? err.message : "Could not connect to your account.");
        setLoading(false);
      }
    };

    void loadInitialSession(0);
    return () => {
      active = false;
    };
  }, [applySession]);

  useEffect(() => {
    function handleSessionEnded(event: Event) {
      const detail = (event as CustomEvent<{ message?: string }>).detail;
      const message =
        detail?.message ||
        "Your session has expired or was signed out from another device. Please sign in again.";
      setUser((current) => {
        if (current) {
          setError(message);
        }
        writeCachedUser(null);
        clearAuthToken();
        return null;
      });
    }
    window.addEventListener("app:session-ended", handleSessionEnded);
    return () => window.removeEventListener("app:session-ended", handleSessionEnded);
  }, []);

  // Multi-device active-tab live sync: polls every 25s ONLY while tab is visible,
  // and syncs immediately when returning to the tab or focusing the window (4s throttle).
  useEffect(() => {
    if (!user) return;
    let active = true;

    const runSync = async (force = false) => {
      if (!active || document.visibilityState !== "visible") return;
      if (syncInFlightRef.current) return;
      const now = Date.now();
      if (!force && now - lastSyncAtRef.current < 4_000) return;

      syncInFlightRef.current = true;
      lastSyncAtRef.current = now;
      try {
        const session = await fetchSession();
        if (!active) return;
        if (session.authenticated) {
          applySession(session);
          window.dispatchEvent(new CustomEvent("app:sync-tick"));
        } else {
          userFingerprintRef.current = "";
          setUser(null);
          if (session.session_end_message) {
            setError(session.session_end_message);
          }
        }
      } catch {
        // Ignore transient network hiccups during background sync
      } finally {
        syncInFlightRef.current = false;
      }
    };

    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void runSync(true);
      }
    }, 25_000);

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void runSync(false);
      }
    };

    const onFocus = () => {
      void runSync(false);
    };

    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("focus", onFocus);

    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("focus", onFocus);
    };
  }, [user?.username, applySession]);

  async function authenticate(
    action: (token: string) => Promise<AuthenticatedUser>,
  ) {
    setError(null);
    try {
      let authenticatedUser: AuthenticatedUser;
      try {
        authenticatedUser = await action(csrfToken);
      } catch (requestError) {
        if (!(requestError instanceof ApiError) || requestError.status !== 403) {
          throw requestError;
        }
        const freshCsrfToken = await fetchCsrfToken();
        setCsrfToken(freshCsrfToken);
        authenticatedUser = await action(freshCsrfToken);
      }
      const refreshedCsrfToken = await fetchCsrfToken();
      setCsrfToken(refreshedCsrfToken);
      applySession(authenticatedUser);
      return authenticatedUser;
    } catch (requestError) {
      const message = requestError instanceof Error
        ? requestError.message
        : "Your request could not be completed.";
      setError(message);
      throw requestError;
    }
  }

  async function login(credentials: Credentials) {
    return authenticate((token) => loginRequest(credentials, token));
  }

  async function loginWithGoogle(credential: string, replaceOldest = false) {
    return authenticate((token) => loginWithGoogleRequest(credential, token, replaceOldest));
  }

  async function register(details: RegistrationDetails) {
    return authenticate((token) => registerRequest(details, token));
  }

  async function logout() {
    const token = csrfToken;
    const activeBearer = getAuthToken();
    // Optimistically clear ALL local auth state synchronously (0ms perceived sign-out, zero race!)
    setError(null);
    userFingerprintRef.current = "";
    writeCachedUser(null);
    clearAuthToken();
    clearSwrCache();
    setUser(null);
    // End backend session & rotate CSRF quietly in the background using the captured Bearer token
    void (async () => {
      try {
        await logoutRequest(token, activeBearer);
      } catch {
        // Backend session may already be expired; local sign-out already completed
      }
      try {
        setCsrfToken(await fetchCsrfToken());
      } catch {
        // Will refetch on next login/register action
      }
    })();
  }

  return (
    <SessionContext.Provider
      value={{ user, csrfToken, loading, error, login, loginWithGoogle, register, logout, refresh, updateUser }}
    >
      {children}
    </SessionContext.Provider>
  );
}

export function useSession(): SessionContextValue {
  const context = useContext(SessionContext);
  if (!context) throw new Error("useSession must be used within SessionProvider.");
  return context;
}

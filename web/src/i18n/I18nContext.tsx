import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useSession } from "../app/SessionContext";
import { fetchCsrfToken } from "../features/authentication/api";
import { apiRequest, ApiError } from "../shared/api";
import { getAuthToken } from "../shared/authToken";
import en from "./locales/en.json";
import hi from "./locales/hi.json";
import te from "./locales/te.json";

export type SupportedLanguage = "en" | "hi" | "te";

export const LANGUAGE_OPTIONS: Array<{ code: SupportedLanguage; label: string; native: string }> = [
  { code: "en", label: "English", native: "English" },
  { code: "hi", label: "Hindi", native: "हिन्दी" },
  { code: "te", label: "Telugu", native: "తెలుగు" },
];

const STATIC_BUNDLES: Record<SupportedLanguage, Record<string, string>> = {
  en,
  hi,
  te,
};

const STORAGE_KEY = "app_language";
const DB_CACHE_PREFIX = "app_db_tr_";

function isSupportedLanguage(code: string | undefined | null): code is SupportedLanguage {
  return code === "en" || code === "hi" || code === "te";
}

function readInitialLanguage(): SupportedLanguage {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (isSupportedLanguage(saved)) return saved;
  } catch {
    // ignore storage failures
  }
  return "en";
}

function readCachedDbMap(lang: SupportedLanguage): Record<string, string> {
  if (lang === "en") return {};
  try {
    const raw = window.localStorage.getItem(`${DB_CACHE_PREFIX}${lang}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

type I18nContextValue = {
  language: SupportedLanguage;
  setLanguage: (next: SupportedLanguage, persistToServer?: boolean) => void;
  t: (key: string, fallback?: string, vars?: Record<string, string | number>) => string;
  trDb: (entityType: string, entityId: string, fieldName: string, fallback: string) => string;
  dbTranslations: Record<string, string>;
  loadingDb: boolean;
  refreshDbTranslations: (lang?: SupportedLanguage) => Promise<void>;
};

const I18nContext = createContext<I18nContextValue | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const { user, csrfToken, updateUser } = useSession();
  const [language, setLanguageState] = useState<SupportedLanguage>(readInitialLanguage);
  const [dbTranslations, setDbTranslations] = useState<Record<string, string>>(() =>
    readCachedDbMap(readInitialLanguage()),
  );
  const [loadingDb, setLoadingDb] = useState(false);
  const pendingLangRef = useRef<SupportedLanguage | null>(null);
  const saveSeqRef = useRef(0);

  const fetchDbBundle = useCallback(async (lang: SupportedLanguage) => {
    if (lang === "en") {
      setDbTranslations({});
      return;
    }
    setLoadingDb(true);
    try {
      const res = await apiRequest<{
        language: string;
        translations: Record<string, string>;
      }>(`/content/translations/?lang=${encodeURIComponent(lang)}`);
      const map = res.translations || {};
      setDbTranslations(map);
      try {
        window.localStorage.setItem(`${DB_CACHE_PREFIX}${lang}`, JSON.stringify(map));
      } catch {
        // ignore quota errors
      }
    } catch {
      // Keep cached map on transient network errors so UX stays instant
    } finally {
      setLoadingDb(false);
    }
  }, []);

  // Sync user's server-saved preferred_language on login / multi-device sync,
  // but never overwrite an in-flight language change the user just clicked.
  useEffect(() => {
    if (user?.preferred_language && isSupportedLanguage(user.preferred_language)) {
      const serverLang = user.preferred_language;
      if (pendingLangRef.current && serverLang !== pendingLangRef.current) {
        return;
      }
      if (pendingLangRef.current && serverLang === pendingLangRef.current) {
        pendingLangRef.current = null;
      }
      if (serverLang !== language) {
        setLanguageState(serverLang);
        setDbTranslations(readCachedDbMap(serverLang));
        try {
          window.localStorage.setItem(STORAGE_KEY, serverLang);
        } catch {
          // ignore
        }
      }
    }
    // Only react to login/account change or server preference changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.username, user?.preferred_language]);

  useEffect(() => {
    document.documentElement.lang = language;
    void fetchDbBundle(language);
  }, [language, fetchDbBundle]);

  const persistLanguageToServer = useCallback(
    async (next: SupportedLanguage, seq: number) => {
      const attemptSave = async (token: string) => {
        await apiRequest("/auth/profile/", {
          method: "PATCH",
          body: { preferred_language: next },
          csrfToken: token || undefined,
        });
      };

      try {
        let token = csrfToken;
        // Bearer-authenticated sessions don't need CSRF; cookie-only sessions do.
        if (!token && !getAuthToken()) {
          try {
            token = await fetchCsrfToken();
          } catch {
            // Try PATCH anyway in case middleware allows it
          }
        }
        try {
          await attemptSave(token);
        } catch (err) {
          if (err instanceof ApiError && err.status === 403) {
            const freshToken = await fetchCsrfToken();
            await attemptSave(freshToken);
          } else {
            throw err;
          }
        }
        if (saveSeqRef.current === seq) {
          pendingLangRef.current = null;
          updateUser({ preferred_language: next });
        }
      } catch {
        // Keep local selection active; next sync won't erase it during this session
        // and we can retry saving whenever the user clicks or reconnects.
        if (saveSeqRef.current === seq) {
          try {
            window.localStorage.setItem(STORAGE_KEY, next);
          } catch {
            // ignore
          }
        }
      }
    },
    [csrfToken, updateUser],
  );

  // If a language save was pending (e.g. offline/cold start), retry once on reconnect or sync tick.
  useEffect(() => {
    if (!user) return;
    const retryPending = () => {
      if (pendingLangRef.current) {
        const next = pendingLangRef.current;
        const seq = ++saveSeqRef.current;
        void persistLanguageToServer(next, seq);
      }
    };
    window.addEventListener("online", retryPending);
    window.addEventListener("app:sync-tick", retryPending);
    return () => {
      window.removeEventListener("online", retryPending);
      window.removeEventListener("app:sync-tick", retryPending);
    };
  }, [user, persistLanguageToServer]);

  const setLanguage = useCallback(
    (next: SupportedLanguage, persistToServer = true) => {
      if (!isSupportedLanguage(next)) return;
      // 1. Instant 0ms UI update from local JSON + cached DB map
      setLanguageState(next);
      setDbTranslations(readCachedDbMap(next));
      try {
        window.localStorage.setItem(STORAGE_KEY, next);
      } catch {
        // ignore
      }
      // 2. Refresh live DB translations silently
      void fetchDbBundle(next);
      // 3. Always persist preference to account DB (works for both Bearer & Cookie sessions)
      if (persistToServer && user) {
        pendingLangRef.current = next;
        const seq = ++saveSeqRef.current;
        updateUser({ preferred_language: next });
        void persistLanguageToServer(next, seq);
      }
    },
    [user, fetchDbBundle, updateUser, persistLanguageToServer],
  );

  const t = useCallback(
    (key: string, fallback?: string, vars?: Record<string, string | number>) => {
      let value = STATIC_BUNDLES[language]?.[key] ?? STATIC_BUNDLES.en[key] ?? fallback ?? key;
      if (vars) {
        for (const [k, v] of Object.entries(vars)) {
          value = value.replaceAll(`{${k}}`, String(v));
        }
      }
      return value;
    },
    [language],
  );

  const trDb = useCallback(
    (entityType: string, entityId: string, fieldName: string, fallback: string) => {
      if (language === "en") return fallback;
      const key = `${entityType}:${entityId}.${fieldName}`;
      return dbTranslations[key] || fallback;
    },
    [language, dbTranslations],
  );

  const value = useMemo<I18nContextValue>(
    () => ({
      language,
      setLanguage,
      t,
      trDb,
      dbTranslations,
      loadingDb,
      refreshDbTranslations: (lang) => fetchDbBundle(lang ?? language),
    }),
    [language, setLanguage, t, trDb, dbTranslations, loadingDb, fetchDbBundle],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("useI18n must be used within I18nProvider.");
  return ctx;
}

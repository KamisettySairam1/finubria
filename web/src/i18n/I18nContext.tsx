import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useSession } from "../app/SessionContext";
import { apiRequest } from "../shared/api";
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

  // Sync user's server-saved preferred_language on login / multi-device sync
  useEffect(() => {
    if (user?.preferred_language && isSupportedLanguage(user.preferred_language)) {
      const serverLang = user.preferred_language;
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
      // 3. Persist preference to account DB & keep local session state in sync
      if (persistToServer && user && csrfToken) {
        updateUser({ preferred_language: next });
        void apiRequest("/auth/profile/", {
          method: "PATCH",
          body: { preferred_language: next },
          csrfToken,
        }).catch(() => {
          // Keep instant local UI switch active even if network drops temporarily
        });
      }
    },
    [user, csrfToken, fetchDbBundle, updateUser],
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

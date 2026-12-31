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
  fetchPlans,
  type SubscriptionPlanItem,
} from "../features/subscriptions/api";
import { useSession } from "./SessionContext";

type SubscriptionContextValue = {
  plans: SubscriptionPlanItem[];
  currentSlug: string;
  currentPlanName: string;
  gatewayEnabled: boolean;
  loading: boolean;
  error: string | null;
  refreshPlans: () => Promise<void>;
  setCurrentSlugLocal: (slug: string) => void;
};

const SubscriptionContext = createContext<SubscriptionContextValue | null>(null);

export function SubscriptionProvider({ children }: { children: ReactNode }) {
  const { user } = useSession();
  const [plans, setPlans] = useState<SubscriptionPlanItem[]>([]);
  const [currentSlug, setCurrentSlug] = useState<string>("plus");
  const [gatewayEnabled, setGatewayEnabled] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const loadedOnceRef = useRef(false);
  const inFlightRef = useRef(false);

  const loadPlans = useCallback(async (silent = false) => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    if (!silent && !loadedOnceRef.current) {
      setLoading(true);
    }
    setError(null);
    try {
      const res = await fetchPlans();
      setPlans(res.results || []);
      setCurrentSlug(res.current_plan_slug || "plus");
      setGatewayEnabled(Boolean(res.gateway_enabled));
      loadedOnceRef.current = true;
    } catch (err) {
      if (!loadedOnceRef.current) {
        setError(err instanceof Error ? err.message : "Could not load plans.");
      }
    } finally {
      inFlightRef.current = false;
      setLoading(false);
    }
  }, []);

  // Preload subscription plans immediately on login / app load so opening the popup is instant.
  useEffect(() => {
    if (!user) return;
    void loadPlans(loadedOnceRef.current);
  }, [user?.username, loadPlans]);

  // Keep plans quietly fresh during background tab syncs.
  useEffect(() => {
    if (!user) return;
    const onSync = () => {
      void loadPlans(true);
    };
    window.addEventListener("app:sync-tick", onSync);
    return () => window.removeEventListener("app:sync-tick", onSync);
  }, [user, loadPlans]);

  const refreshPlans = useCallback(() => loadPlans(true), [loadPlans]);

  const currentPlanName =
    plans.find((p) => p.slug === currentSlug)?.name ||
    (currentSlug ? currentSlug.charAt(0).toUpperCase() + currentSlug.slice(1) : "Plus");

  return (
    <SubscriptionContext.Provider
      value={{
        plans,
        currentSlug,
        currentPlanName,
        gatewayEnabled,
        loading,
        error,
        refreshPlans,
        setCurrentSlugLocal: setCurrentSlug,
      }}
    >
      {children}
    </SubscriptionContext.Provider>
  );
}

export function useSubscription(): SubscriptionContextValue {
  const ctx = useContext(SubscriptionContext);
  if (!ctx) throw new Error("useSubscription must be used within SubscriptionProvider.");
  return ctx;
}

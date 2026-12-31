import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { getProfile, type UserProfile } from "../features/authentication/api";
import { useSession } from "./SessionContext";

type ProfileContextValue = {
  profile: UserProfile | null;
  loaded: boolean;
  refreshProfile: () => Promise<UserProfile | null>;
  setProfileData: (next: UserProfile | null) => void;
};

const ProfileContext = createContext<ProfileContextValue | null>(null);

export function ProfileProvider({ children }: { children: ReactNode }) {
  const { user } = useSession();
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loaded, setLoaded] = useState(false);
  const inFlightRef = useRef(false);
  const loadedUserRef = useRef<string | null>(null);

  const loadProfile = useCallback(async (): Promise<UserProfile | null> => {
    if (inFlightRef.current) return null;
    inFlightRef.current = true;
    try {
      const data = await getProfile();
      setProfile((curr) =>
        curr && JSON.stringify(curr) === JSON.stringify(data) ? curr : data,
      );
      setLoaded(true);
      return data;
    } catch {
      // Keep UI calm and responsive — never force a full-screen error on background preload
      setLoaded(true);
      return null;
    } finally {
      inFlightRef.current = false;
    }
  }, []);

  // Preload profile silently in the background immediately when authenticated (zero loader!)
  useEffect(() => {
    if (!user) {
      loadedUserRef.current = null;
      setProfile(null);
      setLoaded(false);
      return;
    }
    if (loadedUserRef.current !== user.username) {
      loadedUserRef.current = user.username;
      void loadProfile();
    }
  }, [user?.username, loadProfile]);

  // Refresh quietly during active-tab background sync ticks
  useEffect(() => {
    if (!user) return;
    const onSync = () => {
      if (document.visibilityState === "visible") {
        void loadProfile();
      }
    };
    window.addEventListener("app:sync-tick", onSync);
    return () => window.removeEventListener("app:sync-tick", onSync);
  }, [user, loadProfile]);

  return (
    <ProfileContext.Provider
      value={{
        profile,
        loaded,
        refreshProfile: loadProfile,
        setProfileData: setProfile,
      }}
    >
      {children}
    </ProfileContext.Provider>
  );
}

export function useProfile(): ProfileContextValue {
  const ctx = useContext(ProfileContext);
  if (!ctx) throw new Error("useProfile must be used within ProfileProvider.");
  return ctx;
}

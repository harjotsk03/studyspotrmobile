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
import { useAuth } from "./AuthContext";
import { fetchAllSpots } from "../utils/spotsApi";
import {
  primeDiskCache,
  readMemCache,
  writeDiskCache,
} from "../utils/diskCache";

const SPOTS_CACHE_KEY = "spots";

export type SpotsViewMode = "map" | "board";

export type StudySpot = {
  id: string;
  title?: string;
  name?: string;
  description?: string;
  address?: string;
  latitude?: number;
  longitude?: number;
  noise_level?: string;
  noice_level?: string;
  lighting?: string;
  tables?: string;
  food_drink_allowed?: boolean;
  wifi_available?: boolean;
  outlets_available?: boolean;
  whiteboards_available?: boolean;
  group_work_friendly?: boolean;
  open_time?: string;
  close_time?: string;
  is_24_hours?: boolean;
  rating?: number | string;
  rating_count?: number | string;
  created_by_id?: string;
  created_by_name?: string;
  created_by_profile_photo?: string;
  image_url?: string;
  /** "public" (default) or "private" (needs a membership or access). */
  access_type?: "public" | "private" | string;
  /** Who can get in when private, e.g. "WeWork members". */
  access_note?: string | null;
  /** Credit line for an auto-found openly licensed or map photo. */
  image_credit?: string | null;
  [key: string]: unknown;
};

type SpotsContextValue = {
  spots: StudySpot[];
  spotsLoading: boolean;
  spotsError: string | null;
  /** True once the on-disk copy (if any) has been read, so first paint can use it. */
  spotsHydrated: boolean;
  refetchSpots: () => Promise<void>;
  viewMode: SpotsViewMode;
  setViewMode: (mode: SpotsViewMode) => void;
  toggleViewMode: () => void;
};

const SpotsContext = createContext<SpotsContextValue | null>(null);

export function SpotsProvider({ children }: { children: ReactNode }) {
  const { isLoading: authLoading, profile } = useAuth();
  const userId = profile?.userProfile?.id ?? "anon";
  const [spotsHydrated, setSpotsHydrated] = useState(false);
  const spotsRef = useRef<StudySpot[]>([]);
  const [viewMode, setViewMode] = useState<SpotsViewMode>("board");
  const [spots, setSpots] = useState<StudySpot[]>([]);
  const [spotsLoading, setSpotsLoading] = useState(false);
  const [spotsError, setSpotsError] = useState<string | null>(null);

  const toggleViewMode = useCallback(() => {
    setViewMode((m) => (m === "map" ? "board" : "map"));
  }, []);

  const refetchSpots = useCallback(async () => {
    setSpotsLoading(true);
    setSpotsError(null);
    try {
      const list = await fetchAllSpots();
      setSpots(list);
      writeDiskCache(userId, SPOTS_CACHE_KEY, list);
    } catch (e) {
      // Keep showing cached spots if we have them; only surface the error
      // (full-screen retry) when there is nothing to show.
      if (spotsRef.current.length === 0) {
        setSpots([]);
        setSpotsError(e instanceof Error ? e.message : "Failed to load spots");
      }
    } finally {
      setSpotsLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    spotsRef.current = spots;
  }, [spots]);

  // Show the last saved spots immediately, then refresh from the network.
  useEffect(() => {
    if (authLoading) return;
    let cancelled = false;
    setSpotsHydrated(false);
    void (async () => {
      // Prime every launch-time cache (spots, feed, community) while the
      // loading screen is up so those tabs paint instantly from memory.
      await primeDiskCache(userId, [
        SPOTS_CACHE_KEY,
        "feed-friends",
        "communities",
        "events",
      ]);
      const cached = readMemCache<StudySpot[]>(userId, SPOTS_CACHE_KEY);
      if (cancelled) return;
      if (cached && cached.length > 0) {
        spotsRef.current = cached;
        setSpots(cached);
      }
      setSpotsHydrated(true);
      void refetchSpots();
    })();
    return () => {
      cancelled = true;
    };
  }, [authLoading, userId, refetchSpots]);

  const value = useMemo(
    () => ({
      spots,
      spotsLoading,
      spotsError,
      spotsHydrated,
      refetchSpots,
      viewMode,
      setViewMode,
      toggleViewMode,
    }),
    [spots, spotsLoading, spotsError, spotsHydrated, refetchSpots, viewMode, toggleViewMode],
  );

  return (
    <SpotsContext.Provider value={value}>{children}</SpotsContext.Provider>
  );
}

export function useSpots() {
  const ctx = useContext(SpotsContext);
  if (!ctx) {
    throw new Error("useSpots must be used within SpotsProvider");
  }
  return ctx;
}

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useModalScrollLock } from "./useModalScrollLock";

const CHECK_INTERVAL_MS = 30 * 1000; // Every 30s while tab is active (~120 bytes)
const INITIAL_CHECK_DELAY_MS = 4 * 1000; // Catch stale/restored mobile tabs quickly
const MIN_THROTTLE_MS = 2 * 1000;
const SEEN_TS_KEY = "app-seen-build-ts";

type VersionPayload = {
  timestamp?: number;
  buildId?: string;
  builtAt?: string;
};

type RemoteBuildInfo = {
  timestamp: number | null;
  buildId: string;
  source: "version.json" | "index.html" | "none";
};

function getRunningBuildTimestamp(): number | null {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="app-build-timestamp"]');
  const raw = meta?.content?.trim();
  if (!raw) return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function getRunningBuildId(): string {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="app-build-id"]');
  return meta?.content?.trim() || "";
}

function getSeenTimestamp(): number {
  try {
    const parsed = Number(window.sessionStorage.getItem(SEEN_TS_KEY));
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

function setSeenTimestamp(ts: number) {
  try {
    window.sessionStorage.setItem(SEEN_TS_KEY, String(ts));
  } catch {
    // Ignore storage errors in private/restricted browsers
  }
}

function extractTimestamp(payload: VersionPayload): number | null {
  if (typeof payload.timestamp === "number" && Number.isFinite(payload.timestamp) && payload.timestamp > 0) {
    return payload.timestamp;
  }
  if (typeof payload.builtAt === "string") {
    const parsed = Date.parse(payload.builtAt);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return null;
}

async function fetchVersionJson(now: number): Promise<RemoteBuildInfo | null> {
  const response = await fetch(`/version.json?t=${now}`, {
    cache: "no-store",
    headers: {
      "Cache-Control": "no-cache, no-store, must-revalidate",
      Pragma: "no-cache",
    },
  });
  if (!response.ok) return null;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("json")) return null;
  const data = (await response.json()) as VersionPayload;
  const timestamp = extractTimestamp(data);
  if (!timestamp) return null;
  return {
    timestamp,
    buildId: typeof data.buildId === "string" ? data.buildId.trim() : "",
    source: "version.json",
  };
}

async function fetchIndexHtmlBuild(now: number): Promise<RemoteBuildInfo | null> {
  const response = await fetch(`/index.html?t=${now}`, {
    cache: "no-store",
    headers: {
      "Cache-Control": "no-cache, no-store, must-revalidate",
      Pragma: "no-cache",
    },
  });
  if (!response.ok) return null;
  const html = await response.text();
  const tsMatch = html.match(/name="app-build-timestamp"\s+content="(\d+)"/);
  const idMatch = html.match(/name="app-build-id"\s+content="([^"]+)"/);
  const timestamp = tsMatch ? Number(tsMatch[1]) : NaN;
  if (!Number.isFinite(timestamp) || timestamp <= 0) return null;
  return {
    timestamp,
    buildId: idMatch?.[1]?.trim() || "",
    source: "index.html",
  };
}

/**
 * Reliable deployment detector for Desktop & Mobile (works around aggressive CDN caching):
 * - Checks /version.json first, falling back to /index.html meta tags if stale/missing
 * - Runs 4s after mount (catches restored mobile tabs), every 30s while visible,
 *   and immediately on visibilitychange, focus, pageshow (iOS/Android bfcache), and online
 * - Compares both 13-digit epoch timestamp and unique buildId
 * - Renders via createPortal into document.body with z-index 9999
 */
export function UpdatePrompt() {
  const [popupTs, setPopupTs] = useState<number | null>(null);
  const lastCheckAtRef = useRef(0);
  const checkingRef = useRef(false);

  // Strip temporary ?_v= cache-bust parameter after clicking Refresh.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.has("_v")) {
      url.searchParams.delete("_v");
      window.history.replaceState({}, "", url.pathname + url.search + url.hash);
    }
  }, []);

  const checkForUpdate = useCallback(async (force = false) => {
    if (!force && document.visibilityState !== "visible") return null;
    if (checkingRef.current) return null;

    const now = Date.now();
    if (!force && now - lastCheckAtRef.current < MIN_THROTTLE_MS) return null;

    const currentTs = getRunningBuildTimestamp();
    const currentBuildId = getRunningBuildId();
    if (!currentTs) return null;

    lastCheckAtRef.current = now;
    checkingRef.current = true;

    try {
      let remote: RemoteBuildInfo | null = null;
      try {
        remote = await fetchVersionJson(now);
      } catch {
        remote = null;
      }

      // Whenever /version.json is missing OR does not show a strictly newer timestamp
      // (for example, CloudFront/CDN served a cached older copy of /version.json),
      // double-check /index.html meta tags directly.
      const needsHtmlFallback = !remote || remote.timestamp === null || remote.timestamp <= currentTs;

      if (needsHtmlFallback) {
        try {
          const htmlRemote = await fetchIndexHtmlBuild(now);
          if (htmlRemote && htmlRemote.timestamp !== null) {
            if (!remote || remote.timestamp === null || htmlRemote.timestamp > remote.timestamp) {
              remote = htmlRemote;
            }
          }
        } catch {
          // Ignore fallback failure
        }
      }

      if (!remote || remote.timestamp === null) {
        return { currentTs, currentBuildId, latestTs: null, latestBuildId: "", source: "none", triggered: false };
      }

      const latestTs = remote.timestamp;
      const seenTs = getSeenTimestamp();

      const isNewerTs = latestTs > currentTs;
      const isDiffBuildAtSameOrNewer =
        Boolean(remote.buildId && currentBuildId && remote.buildId !== currentBuildId) &&
        latestTs >= currentTs;

      const shouldTrigger = (isNewerTs || isDiffBuildAtSameOrNewer) && latestTs > seenTs;

      if (!isNewerTs && !isDiffBuildAtSameOrNewer) {
        if (currentTs > seenTs) setSeenTimestamp(currentTs);
      } else if (shouldTrigger) {
        setSeenTimestamp(latestTs);
        setPopupTs(latestTs);
      }

      return {
        currentTs,
        currentBuildId,
        latestTs,
        latestBuildId: remote.buildId,
        source: remote.source,
        triggered: shouldTrigger,
      };
    } catch {
      return null;
    } finally {
      checkingRef.current = false;
    }
  }, []);

  useEffect(() => {
    // Sync seen baseline to the running build on mount (do NOT pop up right after F5 on latest build).
    const currentTs = getRunningBuildTimestamp();
    if (currentTs && currentTs > getSeenTimestamp()) {
      setSeenTimestamp(currentTs);
    }

    // Expose tiny live diagnostic helper for desktop/mobile inspection
    (window as unknown as Record<string, unknown>).__finubriaCheckUpdate = () => checkForUpdate(true);

    // Quick initial check catches stale restored tabs (mobile home-screen / bfcache) in 4s
    const initialTimer = window.setTimeout(() => {
      if (document.visibilityState === "visible") {
        void checkForUpdate(false);
      }
    }, INITIAL_CHECK_DELAY_MS);

    const intervalTimer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void checkForUpdate(false);
      }
    }, CHECK_INTERVAL_MS);

    const handleResume = () => {
      if (document.visibilityState === "visible") {
        void checkForUpdate(false);
      }
    };

    const handlePageShow = () => {
      void checkForUpdate(true);
    };

    document.addEventListener("visibilitychange", handleResume);
    window.addEventListener("focus", handleResume);
    window.addEventListener("pageshow", handlePageShow);
    window.addEventListener("online", handleResume);

    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(intervalTimer);
      document.removeEventListener("visibilitychange", handleResume);
      window.removeEventListener("focus", handleResume);
      window.removeEventListener("pageshow", handlePageShow);
      window.removeEventListener("online", handleResume);
    };
  }, [checkForUpdate]);

  const isOpen = popupTs !== null;

  const handleContinue = useCallback(() => {
    setPopupTs(null);
  }, []);

  const handleRefresh = useCallback(() => {
    const token = popupTs ? String(popupTs) : String(Date.now());
    if (popupTs) setSeenTimestamp(popupTs);
    const url = new URL(window.location.href);
    url.searchParams.set("_v", token);
    window.location.replace(url.toString());
  }, [popupTs]);

  useModalScrollLock(isOpen, handleContinue);

  if (!isOpen) {
    return null;
  }

  return createPortal(
    <div
      className="ds-modal-backdrop update-prompt-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="update-prompt-title"
      aria-describedby="update-prompt-desc"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          handleContinue();
        }
      }}
    >
      <div className="ds-modal update-prompt-modal">
        <div className="ds-modal-header">
          <div className="update-prompt-title-row">
            <span className="update-prompt-icon" aria-hidden="true">↻</span>
            <h2 id="update-prompt-title">New update available</h2>
          </div>
          <button
            className="icon-close-button"
            type="button"
            aria-label="Continue without refreshing"
            title="Continue"
            onClick={handleContinue}
          >
            ×
          </button>
        </div>
        <div className="ds-modal-body">
          <p className="update-prompt-message" id="update-prompt-desc">
            A new version of Finubria has been deployed. Refresh to see the latest changes, or click Continue to keep working without reloading.
          </p>
        </div>
        <div className="ds-modal-footer">
          <button
            className="secondary-button"
            type="button"
            onClick={handleContinue}
          >
            Continue
          </button>
          <button
            className="primary-button"
            type="button"
            onClick={handleRefresh}
          >
            Refresh
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

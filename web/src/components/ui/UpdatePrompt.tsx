import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation } from "react-router-dom";
import { useModalScrollLock } from "./useModalScrollLock";

const CHECK_INTERVAL_MS = 30 * 1000; // Every 30s while tab is visible (~113 bytes)
const INITIAL_CHECK_DELAY_MS = 1500; // Catch stale/restored mobile tabs almost immediately
const MIN_THROTTLE_MS = 2 * 1000;
const SEEN_BUILD_KEY = "app-seen-build-id";
const REFRESH_FETCH_TIMEOUT_MS = 1200;

type VersionPayload = {
  timestamp?: number;
  buildId?: string;
  builtAt?: string;
};

type RemoteBuildInfo = {
  timestamp: number | null;
  buildId: string;
  entryScript: string;
  entryStyle: string;
  source: "version.json" | "index.html";
  method: "POST" | "GET";
  xCache: string;
  xAmplifyCache: string;
  bypassedCdn: boolean;
};

export type UpdateCheckResult = {
  currentTs: number | null;
  currentBuildId: string;
  currentEntryScript: string;
  currentEntryStyle: string;
  latestTs: number | null;
  latestBuildId: string;
  latestEntryScript: string;
  latestEntryStyle: string;
  source: "version.json" | "index.html" | "none";
  method: "POST" | "GET" | "none";
  xCache: string;
  xAmplifyCache: string;
  reason: string;
  triggered: boolean;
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

function normalizeAssetPath(raw: string | null | undefined): string {
  if (!raw) return "";
  try {
    return new URL(raw, window.location.origin).pathname;
  } catch {
    return raw.trim();
  }
}

function getRunningEntryScript(): string {
  const script =
    document.querySelector<HTMLScriptElement>('script[type="module"][src*="/assets/"]') ??
    document.querySelector<HTMLScriptElement>('script[type="module"][src]');
  return normalizeAssetPath(script?.getAttribute("src"));
}

function getRunningEntryStyle(): string {
  const link = document.querySelector<HTMLLinkElement>('link[rel="stylesheet"][href*="/assets/index-"]');
  return normalizeAssetPath(link?.getAttribute("href"));
}

function extractEntryScript(html: string): string {
  const match =
    html.match(/<script[^>]+type="module"[^>]+src="([^"]*\/assets\/[^"]+)"/i) ??
    html.match(/<script[^>]+src="([^"]*\/assets\/[^"]+)"[^>]+type="module"/i);
  return normalizeAssetPath(match?.[1]);
}

function extractEntryStyle(html: string): string {
  const match = html.match(/<link[^>]+rel="stylesheet"[^>]+href="([^"]*\/assets\/index-[^"]+)"/i);
  return normalizeAssetPath(match?.[1]);
}

function buildKeyOf(info: { timestamp: number | null; buildId: string; entryScript: string }): string {
  return info.buildId || (info.timestamp ? String(info.timestamp) : "") || info.entryScript;
}

function getSeenBuildKeys(): Set<string> {
  try {
    const raw = window.sessionStorage.getItem(SEEN_BUILD_KEY) || "";
    return new Set(
      raw
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    );
  } catch {
    return new Set();
  }
}

function markSeenBuildKey(key: string) {
  if (!key) return;
  try {
    const existing = Array.from(getSeenBuildKeys());
    if (existing.includes(key)) return;
    // Cap history to last 20 build IDs so storage never grows
    const next = [...existing.slice(-19), key];
    window.sessionStorage.setItem(SEEN_BUILD_KEY, next.join(","));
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

/**
 * AWS Amplify Gen 3 / CloudFront caches GET requests for up to 1 year (s-maxage=31536000)
 * and strips query strings (?t=...). POST requests to static assets bypass BOTH
 * CloudFront edge cache AND X-Amplify-Cache (always Age: 0, Miss/Miss) and return 200 OK.
 * Falls back to GET only if the host rejects POST (e.g. 405 Method Not Allowed on vite preview).
 */
async function fetchBypassingCdn(path: string, now: number): Promise<{ response: Response; method: "POST" | "GET" } | null> {
  try {
    const postRes = await fetch(path, {
      method: "POST",
      cache: "no-store",
      credentials: "omit",
    });
    if (postRes.ok) {
      return { response: postRes, method: "POST" };
    }
    if (postRes.status !== 403 && postRes.status !== 404 && postRes.status !== 405 && postRes.status !== 501) {
      return null;
    }
  } catch {
    // Network or server rejected POST — try GET fallback below
  }

  try {
    const getRes = await fetch(`${path}?_t=${now}`, {
      method: "GET",
      cache: "no-store",
      credentials: "omit",
    });
    if (getRes.ok) {
      return { response: getRes, method: "GET" };
    }
  } catch {
    return null;
  }

  return null;
}

function isOriginFresh(method: "POST" | "GET", xCache: string, xAmplifyCache: string): boolean {
  const cfHit = /hit/i.test(xCache);
  const ampHit = /hit/i.test(xAmplifyCache);
  if (cfHit || ampHit) return false;
  return method === "POST";
}

async function fetchVersionJson(now: number): Promise<RemoteBuildInfo | null> {
  const result = await fetchBypassingCdn("/version.json", now);
  if (!result) return null;
  const { response, method } = result;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("json")) return null;
  const data = (await response.json()) as VersionPayload;
  const timestamp = extractTimestamp(data);
  if (!timestamp) return null;
  const xCache = response.headers.get("x-cache") ?? "";
  const xAmplifyCache = response.headers.get("x-amplify-cache") ?? "";
  return {
    timestamp,
    buildId: typeof data.buildId === "string" ? data.buildId.trim() : "",
    entryScript: "",
    entryStyle: "",
    source: "version.json",
    method,
    xCache,
    xAmplifyCache,
    bypassedCdn: isOriginFresh(method, xCache, xAmplifyCache),
  };
}

async function fetchIndexHtmlBuild(now: number): Promise<RemoteBuildInfo | null> {
  const result = await fetchBypassingCdn("/index.html", now);
  if (!result) return null;
  const { response, method } = result;
  const html = await response.text();
  const tsMatch = html.match(/name="app-build-timestamp"\s+content="(\d+)"/);
  const idMatch = html.match(/name="app-build-id"\s+content="([^"]+)"/);
  const entryScript = extractEntryScript(html);
  const entryStyle = extractEntryStyle(html);
  const timestamp = tsMatch ? Number(tsMatch[1]) : NaN;
  const validTs = Number.isFinite(timestamp) && timestamp > 0 ? timestamp : null;
  if (!validTs && !entryScript) return null;
  const xCache = response.headers.get("x-cache") ?? "";
  const xAmplifyCache = response.headers.get("x-amplify-cache") ?? "";
  return {
    timestamp: validTs,
    buildId: idMatch?.[1]?.trim() || "",
    entryScript,
    entryStyle,
    source: "index.html",
    method,
    xCache,
    xAmplifyCache,
    bypassedCdn: isOriginFresh(method, xCache, xAmplifyCache),
  };
}

function detectDiff(
  current: { timestamp: number | null; buildId: string; entryScript: string; entryStyle: string },
  remote: RemoteBuildInfo,
): { different: boolean; reason: string } {
  // 1. Entry JS bundle hash changed (bulletproof proof of a new production bundle)
  if (remote.entryScript && current.entryScript && remote.entryScript !== current.entryScript) {
    return { different: true, reason: "entry-script-changed" };
  }

  // 2. Entry CSS bundle hash changed (e.g. CSS-only fix such as Notes theme/background)
  if (remote.entryStyle && current.entryStyle && remote.entryStyle !== current.entryStyle) {
    return { different: true, reason: "entry-style-changed" };
  }

  // 3. Timestamp comparison
  if (remote.timestamp !== null && current.timestamp !== null) {
    if (remote.timestamp > current.timestamp) {
      return { different: true, reason: "newer-timestamp" };
    }
    if (remote.bypassedCdn && remote.timestamp < current.timestamp) {
      // Only trust an older timestamp when the response came straight from the live origin (rollback)
      return { different: true, reason: "origin-rollback-timestamp" };
    }
  }

  // 4. Same/newer timestamp with a different buildId (only trust same-ts mismatch if origin-fresh)
  if (remote.buildId && current.buildId && remote.buildId !== current.buildId) {
    if (
      remote.bypassedCdn ||
      remote.timestamp === null ||
      current.timestamp === null ||
      remote.timestamp > current.timestamp
    ) {
      return { different: true, reason: "build-id-changed" };
    }
  }

  return { different: false, reason: "up-to-date" };
}

/**
 * Reliable deployment detector for Desktop & Mobile (built for AWS Amplify Gen 3 / CloudFront):
 * - Uses POST /version.json & POST /index.html to bypass CloudFront & X-Amplify-Cache completely
 *   (falls back to GET only if a host rejects POST)
 * - Compares 3 independent signals: build timestamp, buildId, and entry JS/CSS bundle hashes
 * - Checks 1.5s after mount, every 30s while visible, on every SPA route change,
 *   and immediately on visibilitychange, focus, pageshow (bfcache), and online
 * - Renders via createPortal into document.body with z-index 9999
 */
export function UpdatePrompt() {
  const location = useLocation();
  const [pendingInfo, setPendingInfo] = useState<{ key: string; ts: number | null } | null>(null);
  const lastCheckAtRef = useRef(0);
  const checkingRef = useRef(false);
  const mountedPathRef = useRef(location.pathname);

  // Strip temporary ?_v= cache-bust parameter after clicking Refresh.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.has("_v")) {
      url.searchParams.delete("_v");
      window.history.replaceState({}, "", url.pathname + url.search + url.hash);
    }
  }, []);

  const checkForUpdate = useCallback(async (force = false, skipThrottle = false): Promise<UpdateCheckResult | null> => {
    if (!force && document.visibilityState !== "visible") return null;
    if (checkingRef.current) return null;

    const now = Date.now();
    if (!force && !skipThrottle && now - lastCheckAtRef.current < MIN_THROTTLE_MS) return null;

    const currentTs = getRunningBuildTimestamp();
    const currentBuildId = getRunningBuildId();
    const currentEntryScript = getRunningEntryScript();
    const currentEntryStyle = getRunningEntryStyle();
    if (!currentTs && !currentEntryScript) return null;

    lastCheckAtRef.current = now;
    checkingRef.current = true;

    try {
      const current = {
        timestamp: currentTs,
        buildId: currentBuildId,
        entryScript: currentEntryScript,
        entryStyle: currentEntryStyle,
      };

      let bestRemote: RemoteBuildInfo | null = null;
      let bestDiff = { different: false, reason: "up-to-date" };

      try {
        const versionRemote = await fetchVersionJson(now);
        if (versionRemote) {
          bestRemote = versionRemote;
          bestDiff = detectDiff(current, versionRemote);
        }
      } catch {
        // Proceed to /index.html check below
      }

      // If /version.json didn't already confirm a new deploy, always verify live /index.html
      // (catches stale CDN version.json AND changed entry JS/CSS bundle hashes).
      if (!bestDiff.different) {
        try {
          const htmlRemote = await fetchIndexHtmlBuild(now);
          if (htmlRemote) {
            const htmlDiff = detectDiff(current, htmlRemote);
            if (htmlDiff.different || !bestRemote || (htmlRemote.timestamp ?? 0) > (bestRemote.timestamp ?? 0)) {
              bestRemote = htmlRemote;
              bestDiff = htmlDiff;
            }
          }
        } catch {
          // Ignore fallback failure
        }
      }

      if (!bestRemote) {
        return {
          currentTs,
          currentBuildId,
          currentEntryScript,
          currentEntryStyle,
          latestTs: null,
          latestBuildId: "",
          latestEntryScript: "",
          latestEntryStyle: "",
          source: "none",
          method: "none",
          xCache: "",
          xAmplifyCache: "",
          reason: "no-remote-response",
          triggered: false,
        };
      }

      const remoteKey =
        bestDiff.reason === "entry-script-changed"
          ? bestRemote.entryScript
          : bestDiff.reason === "entry-style-changed"
            ? bestRemote.entryStyle
            : buildKeyOf(bestRemote);
      const seenKeys = getSeenBuildKeys();
      const shouldTrigger = bestDiff.different && Boolean(remoteKey) && !seenKeys.has(remoteKey);

      if (!bestDiff.different) {
        const currentKey = buildKeyOf({ timestamp: currentTs, buildId: currentBuildId, entryScript: currentEntryScript });
        markSeenBuildKey(currentKey);
      } else if (shouldTrigger) {
        markSeenBuildKey(remoteKey);
        setPendingInfo({ key: remoteKey, ts: bestRemote.timestamp });
      }

      return {
        currentTs,
        currentBuildId,
        currentEntryScript,
        currentEntryStyle,
        latestTs: bestRemote.timestamp,
        latestBuildId: bestRemote.buildId,
        latestEntryScript: bestRemote.entryScript,
        latestEntryStyle: bestRemote.entryStyle,
        source: bestRemote.source,
        method: bestRemote.method,
        xCache: bestRemote.xCache,
        xAmplifyCache: bestRemote.xAmplifyCache,
        reason: bestDiff.different ? (shouldTrigger ? bestDiff.reason : "already-seen") : bestDiff.reason,
        triggered: shouldTrigger,
      };
    } catch {
      return null;
    } finally {
      checkingRef.current = false;
    }
  }, []);

  useEffect(() => {
    // Record the running build as seen on mount (never pop up right after a fresh load).
    const currentKey = buildKeyOf({
      timestamp: getRunningBuildTimestamp(),
      buildId: getRunningBuildId(),
      entryScript: getRunningEntryScript(),
    });
    markSeenBuildKey(currentKey);

    // Expose live diagnostic helper for desktop/mobile inspection
    (window as unknown as Record<string, unknown>).__finubriaCheckUpdate = () => checkForUpdate(true);

    // Quick initial check catches stale restored tabs (mobile home-screen / bfcache) in 1.5s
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

  // Also check whenever the user navigates between routes (e.g. opening Notes from a stale tab).
  useEffect(() => {
    if (mountedPathRef.current === location.pathname) return;
    mountedPathRef.current = location.pathname;
    if (document.visibilityState === "visible") {
      void checkForUpdate(false, true);
    }
  }, [location.pathname, checkForUpdate]);

  const isOpen = pendingInfo !== null;

  const handleContinue = useCallback(() => {
    setPendingInfo(null);
  }, []);

  const handleRefresh = useCallback(() => {
    const token = pendingInfo?.ts ? String(pendingInfo.ts) : String(Date.now());
    if (pendingInfo?.key) markSeenBuildKey(pendingInfo.key);

    // Force-revalidate the browser's own HTTP cache entry for this route (capped for instant feel),
    // then hard-replace with a cache-busting parameter.
    const navigateNow = () => {
      const url = new URL(window.location.href);
      url.searchParams.set("_v", token);
      window.location.replace(url.toString());
    };

    let navigated = false;
    const done = () => {
      if (navigated) return;
      navigated = true;
      navigateNow();
    };

    const safetyTimer = window.setTimeout(done, REFRESH_FETCH_TIMEOUT_MS);
    fetch(window.location.pathname, { method: "GET", cache: "reload" })
      .catch(() => undefined)
      .finally(() => {
        window.clearTimeout(safetyTimer);
        done();
      });
  }, [pendingInfo]);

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
            A new version of Finubria has been deployed. Refresh now to load the latest fixes and features, or tap Continue to keep working without reloading.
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

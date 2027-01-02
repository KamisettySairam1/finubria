/**
 * Lightweight in-memory Stale-While-Revalidate (SWR) cache + global sync indicator.
 *
 * - On fresh page load / browser refresh (F5): cache is EMPTY -> normal loader shows.
 * - On SPA navigation (e.g. Overview -> Loans -> Overview): cached data renders in 0ms
 *   with ZERO loader flash while a silent background API call updates values smoothly.
 * - Cleared immediately on logout so accounts never leak data across sessions.
 */

const cache = new Map<string, unknown>();

export function getSwr<T>(key: string): T | undefined {
  return cache.get(key) as T | undefined;
}

export function setSwr<T>(key: string, value: T): void {
  cache.set(key, value);
}

export function deleteSwrPrefix(prefix: string): void {
  for (const key of Array.from(cache.keys())) {
    if (key.startsWith(prefix)) cache.delete(key);
  }
}

export function clearSwrCache(): void {
  cache.clear();
}

// ---- Global Background Sync Counter (drives header green sync icon) ----
type SyncListener = (activeCount: number) => void;
const syncListeners = new Set<SyncListener>();
let activeRequests = 0;

function emitSync() {
  for (const fn of syncListeners) {
    try {
      fn(activeRequests);
    } catch {
      // ignore subscriber errors
    }
  }
}

export function beginGlobalSync(): void {
  activeRequests += 1;
  emitSync();
}

export function endGlobalSync(): void {
  activeRequests = Math.max(0, activeRequests - 1);
  emitSync();
}

export function subscribeGlobalSync(listener: SyncListener): () => void {
  syncListeners.add(listener);
  listener(activeRequests);
  return () => {
    syncListeners.delete(listener);
  };
}

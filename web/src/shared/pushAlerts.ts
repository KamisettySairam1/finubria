const FIRED_KEY = "finubria-fired-reminder-alerts-v1";

export function isPushSupported(): boolean {
  return typeof window !== "undefined" && "Notification" in window;
}

export function getNotificationPermission(): NotificationPermission | "unsupported" {
  if (!isPushSupported()) return "unsupported";
  return Notification.permission;
}

export async function ensureNotificationServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return null;
  try {
    return await navigator.serviceWorker.register("/sw-notifications.js", { scope: "/" });
  } catch {
    return null;
  }
}

export async function requestSystemNotificationPermission(): Promise<NotificationPermission | "unsupported"> {
  if (!isPushSupported()) return "unsupported";
  const perm = await Notification.requestPermission();
  if (perm === "granted") {
    await ensureNotificationServiceWorker();
  }
  return perm;
}

export async function showSystemNotification(
  title: string,
  body: string,
  url = "/reminders",
): Promise<boolean> {
  if (!isPushSupported() || Notification.permission !== "granted") return false;
  try {
    const reg = await ensureNotificationServiceWorker();
    if (reg && "showNotification" in reg) {
      await reg.showNotification(title, {
        body,
        icon: "/icon-192.png",
        badge: "/favicon-64.png",
        tag: `finubria-${title}-${url}`,
        data: { url },
      });
      return true;
    }
    const n = new Notification(title, {
      body,
      icon: "/icon-192.png",
    });
    n.onclick = () => {
      window.focus();
      window.location.href = url;
    };
    return true;
  } catch {
    return false;
  }
}

function getFiredSet(): Set<string> {
  try {
    const raw = window.localStorage.getItem(FIRED_KEY) || "[]";
    const parsed = JSON.parse(raw);
    return new Set(Array.isArray(parsed) ? parsed.slice(-100) : []);
  } catch {
    return new Set();
  }
}

function markFired(key: string) {
  try {
    const next = Array.from(getFiredSet());
    next.push(key);
    window.localStorage.setItem(FIRED_KEY, JSON.stringify(next.slice(-100)));
  } catch {
    // ignore storage limits
  }
}

export function triggerDueReminderAlerts(
  reminders: Array<{ id: number; title: string; due_at: string; status: string }>,
) {
  if (!isPushSupported() || Notification.permission !== "granted") return;
  const now = Date.now();
  const fired = getFiredSet();
  for (const r of reminders) {
    if (r.status !== "open") continue;
    const dueMs = new Date(r.due_at).getTime();
    if (!Number.isFinite(dueMs)) continue;
    const diffMin = (dueMs - now) / 60_000;
    // Alert at ≤ 60 min before due, or when overdue (deduplicated per reminder + due timestamp)
    if (diffMin <= 60) {
      const bucket = diffMin <= 0 ? "due" : "soon";
      const key = `${r.id}:${r.due_at}:${bucket}`;
      if (fired.has(key)) continue;
      markFired(key);
      const msg =
        diffMin <= 0
          ? "Due now — open Reminders to complete or confirm payment."
          : `${Math.max(1, Math.round(diffMin))} minute(s) to go.`;
      void showSystemNotification(`Finubria Alarm: ${r.title}`, msg, "/reminders");
    }
  }
}

export function formatReminderCountdown(dueIso: string, nowMs: number): {
  label: string;
  tone: "upcoming" | "soon" | "overdue";
} {
  const dueMs = new Date(dueIso).getTime();
  if (!Number.isFinite(dueMs)) return { label: "—", tone: "upcoming" };
  const diffMs = dueMs - nowMs;
  const absMin = Math.floor(Math.abs(diffMs) / 60_000);
  const absHr = Math.floor(absMin / 60);
  const absDays = Math.floor(absHr / 24);

  if (diffMs < -60_000) {
    if (absDays >= 1) return { label: `Overdue by ${absDays} day${absDays === 1 ? "" : "s"}`, tone: "overdue" };
    if (absHr >= 1) return { label: `Overdue by ${absHr} hr${absHr === 1 ? "" : "s"}`, tone: "overdue" };
    return { label: `Overdue by ${Math.max(1, absMin)} min`, tone: "overdue" };
  }
  if (absMin <= 1) return { label: "Due now", tone: "soon" };
  if (absDays >= 1) return { label: `${absDays} day${absDays === 1 ? "" : "s"} to go`, tone: absDays <= 1 ? "soon" : "upcoming" };
  if (absHr >= 1) return { label: `${absHr} hr${absHr === 1 ? "" : "s"} to go`, tone: "soon" };
  return { label: `${absMin} minute${absMin === 1 ? "" : "s"} to go`, tone: "soon" };
}

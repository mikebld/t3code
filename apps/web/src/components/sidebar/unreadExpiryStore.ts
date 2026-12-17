import { useSyncExternalStore } from "react";

import { advanceUnreadExpiryState, type UnreadExpiryState } from "./unreadExpiry.logic";

const STORAGE_KEY = "t3code:sidebar-unread-expiry";

let cachedState: UnreadExpiryState | null = null;
const listeners = new Set<() => void>();
let detachActivity: (() => void) | null = null;

function readStoredState(): UnreadExpiryState | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (
      typeof parsed === "object" &&
      parsed !== null &&
      "lastActiveAt" in parsed &&
      "expiredBefore" in parsed &&
      typeof parsed.lastActiveAt === "number" &&
      typeof parsed.expiredBefore === "number"
    ) {
      return {
        lastActiveAt: parsed.lastActiveAt,
        expiredBefore: parsed.expiredBefore,
      };
    }
  } catch {
    // Ignore storage errors.
  }
  return null;
}

function writeStoredState(state: UnreadExpiryState): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage errors.
  }
}

function ensureState(): UnreadExpiryState {
  if (cachedState === null) {
    cachedState = readStoredState() ?? { lastActiveAt: Date.now(), expiredBefore: 0 };
  }
  return cachedState;
}

function emit(): void {
  for (const listener of listeners) {
    listener();
  }
}

function recordUserActivity(nowMs = Date.now()): void {
  const stored = readStoredState();
  const base = stored ?? ensureState();
  const prevExpiredBefore = ensureState().expiredBefore;
  const result = advanceUnreadExpiryState(base, nowMs);
  cachedState = result.state;
  if (result.shouldPersist) {
    writeStoredState(result.state);
  }
  if (result.expiryChanged || result.state.expiredBefore !== prevExpiredBefore) {
    emit();
  }
}

export function markAllUnseenCompletionsRead(nowMs = Date.now()): void {
  cachedState = { lastActiveAt: nowMs, expiredBefore: nowMs };
  writeStoredState(cachedState);
  emit();
}

function startActivityTracking(): void {
  if (detachActivity !== null || typeof window === "undefined") return;
  const onActivity = () => {
    if (document.visibilityState === "visible") {
      recordUserActivity();
    }
  };
  onActivity();
  const opts: AddEventListenerOptions = { capture: true, passive: true };
  window.addEventListener("pointerdown", onActivity, opts);
  window.addEventListener("keydown", onActivity, opts);
  window.addEventListener("focus", onActivity, opts);
  document.addEventListener("visibilitychange", onActivity, opts);
  detachActivity = () => {
    window.removeEventListener("pointerdown", onActivity, opts);
    window.removeEventListener("keydown", onActivity, opts);
    window.removeEventListener("focus", onActivity, opts);
    document.removeEventListener("visibilitychange", onActivity, opts);
    detachActivity = null;
  };
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1) {
    startActivityTracking();
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      detachActivity?.();
    }
  };
}

function getSnapshot(): number {
  return ensureState().expiredBefore;
}

function getServerSnapshot(): number {
  return 0;
}

/** Epoch ms cutoff below which unseen-completion badges are auto-expired (6h idle or mark-all-read). */
export function useUnreadExpiredBefore(): number {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

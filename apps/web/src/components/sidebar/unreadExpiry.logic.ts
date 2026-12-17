import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { hasUnseenCompletion } from "@t3tools/client-runtime/state/thread-status";

export const UNREAD_EXPIRY_IDLE_MS = 6 * 60 * 60 * 1_000;
export const UNREAD_ACTIVITY_PERSIST_MS = 60_000;

export interface UnreadExpiryState {
  readonly lastActiveAt: number;
  readonly expiredBefore: number;
}

export interface UnreadExpiryTransition {
  readonly state: UnreadExpiryState;
  readonly expiryChanged: boolean;
  readonly shouldPersist: boolean;
}

/**
 * Advances the idle-expiry cursor on user activity. After 6+ hours away, previously unseen
 * completions expire so returning to the app does not surface stale "Needs you" dots.
 */
export function advanceUnreadExpiryState(
  previous: UnreadExpiryState | null,
  nowMs: number,
): UnreadExpiryTransition {
  if (previous === null) {
    return {
      state: { lastActiveAt: nowMs, expiredBefore: 0 },
      expiryChanged: false,
      shouldPersist: true,
    };
  }
  if (nowMs - previous.lastActiveAt >= UNREAD_EXPIRY_IDLE_MS) {
    return {
      state: { lastActiveAt: nowMs, expiredBefore: nowMs },
      expiryChanged: previous.expiredBefore !== nowMs,
      shouldPersist: true,
    };
  }
  if (nowMs - previous.lastActiveAt >= UNREAD_ACTIVITY_PERSIST_MS) {
    return {
      state: { ...previous, lastActiveAt: nowMs },
      expiryChanged: false,
      shouldPersist: true,
    };
  }
  return {
    state: previous,
    expiryChanged: false,
    shouldPersist: false,
  };
}

/** True when a thread has an unseen completion that is still newer than the unread expiry cutoff. */
export function hasFreshUnseenCompletion(
  thread: Pick<EnvironmentThreadShell, "latestRun"> & {
    readonly lastVisitedAt?: string | null | undefined;
  },
  expiredBeforeMs: number,
): boolean {
  if (!hasUnseenCompletion(thread)) return false;
  if (expiredBeforeMs <= 0) return true;
  const completedAt = thread.latestRun?.completedAt;
  if (!completedAt) return false;
  const completedMs = Date.parse(completedAt);
  if (Number.isNaN(completedMs)) return true;
  return completedMs > expiredBeforeMs;
}

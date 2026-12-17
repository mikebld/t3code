import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";

import { hasUnseenCompletion } from "@t3tools/client-runtime/state/thread-status";

export type AgentChimeEvent = "approval" | "error" | "done";

export interface ThreadChimeSnapshot {
  readonly blocked: boolean;
  readonly working: boolean;
  readonly errored: boolean;
  readonly unseenDone: boolean;
}

const EVENT_PRIORITY: Record<AgentChimeEvent, number> = {
  approval: 0,
  error: 1,
  done: 2,
};

function isWorkingThread(thread: EnvironmentThreadShell): boolean {
  if (thread.remoteWorking) return true;
  const status = thread.runtime?.status;
  return status === "running" || status === "starting" || status === "preparing";
}

function isErroredThread(thread: EnvironmentThreadShell): boolean {
  return thread.runtime?.status === "failed" || thread.latestRun?.status === "failed";
}

export function captureThreadChimeSnapshots(
  threads: ReadonlyArray<EnvironmentThreadShell>,
): Map<string, ThreadChimeSnapshot> {
  const map = new Map<string, ThreadChimeSnapshot>();
  for (const thread of threads) {
    if (thread.archivedAt != null || thread.deletedAt != null) continue;
    const key = scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
    map.set(key, {
      blocked: thread.hasPendingApprovals || thread.hasPendingUserInput,
      working: isWorkingThread(thread),
      errored: isErroredThread(thread),
      unseenDone: hasUnseenCompletion(thread),
    });
  }
  return map;
}

/**
 * Compares previous and current thread snapshots and returns the highest-priority newly triggered
 * chime event, or null when nothing actionable transitioned.
 */
export function detectAgentChimeTransition(
  previous: ReadonlyMap<string, ThreadChimeSnapshot> | null,
  next: ReadonlyMap<string, ThreadChimeSnapshot>,
): AgentChimeEvent | null {
  if (previous === null) return null;

  let chosen: AgentChimeEvent | null = null;
  const consider = (event: AgentChimeEvent) => {
    if (chosen === null || EVENT_PRIORITY[event] < EVENT_PRIORITY[chosen]) {
      chosen = event;
    }
  };

  for (const [key, current] of next) {
    const prev = previous.get(key);
    if (!prev) {
      if (current.blocked) consider("approval");
      continue;
    }
    if (!prev.blocked && current.blocked) {
      consider("approval");
    }
    if (!prev.errored && current.errored) {
      consider("error");
    }
    if (prev.working && !current.working && !current.errored && current.unseenDone) {
      consider("done");
    }
  }

  return chosen;
}

const BADGE_PREFIX_PATTERN = /^\(\d+\)\s+/;

export function stripTitleBadge(title: string): string {
  return title.replace(BADGE_PREFIX_PATTERN, "");
}

export function formatWindowTitleWithBadge(currentTitle: string, waitingCount: number): string {
  const clean = stripTitleBadge(currentTitle);
  if (waitingCount <= 0) return clean;
  return `(${waitingCount}) ${clean}`;
}

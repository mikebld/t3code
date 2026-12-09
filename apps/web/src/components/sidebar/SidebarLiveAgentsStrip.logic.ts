import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";

export type LiveAgentPriority = "approval" | "input" | "working";

export interface LiveAgentEntry {
  readonly thread: EnvironmentThreadShell;
  readonly threadKey: string;
  readonly priority: LiveAgentPriority;
}

const PRIORITY_RANK: Record<LiveAgentPriority, number> = {
  approval: 0,
  input: 1,
  working: 2,
};

export function classifyLiveAgentPriority(
  thread: Pick<
    EnvironmentThreadShell,
    | "archivedAt"
    | "deletedAt"
    | "hasPendingApprovals"
    | "hasPendingUserInput"
    | "pendingSubagentRequest"
    | "pendingGuestMessageCount"
    | "remoteWorking"
    | "blockedOnThreadWait"
    | "runtime"
  >,
): LiveAgentPriority | null {
  if (thread.archivedAt != null || thread.deletedAt != null) return null;
  if (thread.hasPendingApprovals || thread.pendingSubagentRequest === "approval") {
    return "approval";
  }
  if (
    thread.hasPendingUserInput ||
    thread.pendingSubagentRequest === "user_input" ||
    (thread.pendingGuestMessageCount ?? 0) > 0
  ) {
    return "input";
  }
  const status = thread.runtime?.status;
  if (
    thread.remoteWorking ||
    (status === "running" && thread.blockedOnThreadWait !== true) ||
    status === "waiting" ||
    status === "preparing" ||
    status === "starting" ||
    status === "queued"
  ) {
    return "working";
  }
  return null;
}

export function selectLiveAgentThreads(
  threads: ReadonlyArray<EnvironmentThreadShell>,
): readonly LiveAgentEntry[] {
  const entries: LiveAgentEntry[] = [];
  for (const thread of threads) {
    const priority = classifyLiveAgentPriority(thread);
    if (priority === null) continue;
    entries.push({
      thread,
      threadKey: scopedThreadKey({ environmentId: thread.environmentId, threadId: thread.id }),
      priority,
    });
  }
  entries.sort((left, right) => {
    const rankDiff = PRIORITY_RANK[left.priority] - PRIORITY_RANK[right.priority];
    if (rankDiff !== 0) return rankDiff;
    const leftTs = left.thread.updatedAt ?? "";
    const rightTs = right.thread.updatedAt ?? "";
    return rightTs.localeCompare(leftTs);
  });
  return entries;
}

const AUTO_MINIMIZE_SCROLL_TOP_PX = 40;
const AUTO_EXPAND_SCROLL_TOP_PX = 4;
const AUTO_MINIMIZE_MIN_OVERFLOW_PX = 140;

/**
 * Hysteresis for auto-minimizing the sticky live strip on scroll.
 * Requires enough scrollable overflow that shrinking the sticky header cannot clamp scrollTop
 * back to 0 and cause a bounce loop.
 */
export function resolveLiveStripAutoMinimized(input: {
  readonly currentlyMinimized: boolean;
  readonly scrollTop: number;
  readonly scrollHeight: number;
  readonly clientHeight: number;
}): boolean {
  const { currentlyMinimized, scrollTop, scrollHeight, clientHeight } = input;
  if (scrollTop <= AUTO_EXPAND_SCROLL_TOP_PX) return false;
  if (currentlyMinimized) return true;
  const overflow = scrollHeight - clientHeight;
  return scrollTop > AUTO_MINIMIZE_SCROLL_TOP_PX && overflow > AUTO_MINIMIZE_MIN_OVERFLOW_PX;
}

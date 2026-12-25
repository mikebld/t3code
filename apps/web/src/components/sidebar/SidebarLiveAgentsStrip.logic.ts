import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { effectiveSnoozed } from "@t3tools/client-runtime/state/thread-settled";
import { isDelegatedAppThread } from "@t3tools/contracts/orchestrationV2";

import { hasFreshUnseenCompletion } from "./unreadExpiry.logic";

export type LiveAgentPriority = "approval" | "input" | "working";
export type AttentionQueueKind = "approval" | "input" | "unseen";

export interface AttentionQueueEntry {
  readonly thread: EnvironmentThreadShell;
  readonly threadKey: string;
  readonly kind: AttentionQueueKind;
}

export interface LiveAgentEntry {
  readonly thread: EnvironmentThreadShell;
  readonly threadKey: string;
  readonly priority: LiveAgentPriority;
}

export interface LiveSubagentItem {
  readonly key: string;
  readonly kind: "thread" | "task";
  readonly title: string;
  readonly priority: LiveAgentPriority;
  readonly targetThread: EnvironmentThreadShell;
  readonly targetThreadKey: string;
  readonly thread: EnvironmentThreadShell | null;
  readonly threadKey: string | null;
  readonly providerInstanceId: string | null;
  readonly parentTitle: string | null;
}

export interface LiveAgentGroup {
  readonly parent: EnvironmentThreadShell;
  readonly parentKey: string;
  /** Null when the parent thread is idle/waiting and shown only because it owns running subagents. */
  readonly parentPriority: LiveAgentPriority | null;
  readonly groupPriority: LiveAgentPriority;
  readonly subagents: readonly LiveSubagentItem[];
}

export interface LiveAgentsModel {
  readonly groups: readonly LiveAgentGroup[];
  readonly orphanSubagents: readonly LiveSubagentItem[];
  readonly mainThreadCount: number;
  readonly subagentCount: number;
  readonly attentionCount: number;
  readonly subagentAttentionCount: number;
}

const PRIORITY_RANK: Record<LiveAgentPriority, number> = {
  approval: 0,
  input: 1,
  working: 2,
};

function higherPriority(left: LiveAgentPriority, right: LiveAgentPriority): LiveAgentPriority {
  return PRIORITY_RANK[left] <= PRIORITY_RANK[right] ? left : right;
}

export function isSubagentLiveThread(
  thread: Pick<EnvironmentThreadShell, "lineage" | "delegatedFrom">,
): boolean {
  return isDelegatedAppThread({
    lineage: thread.lineage ?? {
      parentThreadId: null,
      relationshipToParent: null,
      rootThreadId: "" as EnvironmentThreadShell["id"],
    },
    delegatedFrom: thread.delegatedFrom ?? undefined,
  });
}

function directParentKeyOf(thread: EnvironmentThreadShell): string | null {
  if (thread.delegatedFrom != null) {
    return scopedThreadKey({
      environmentId: thread.delegatedFrom.environmentId,
      threadId: thread.delegatedFrom.threadId,
    });
  }
  if (
    thread.lineage?.relationshipToParent === "subagent" &&
    thread.lineage.parentThreadId != null
  ) {
    return scopedThreadKey({
      environmentId: thread.environmentId,
      threadId: thread.lineage.parentThreadId,
    });
  }
  return null;
}

function resolveRootParentThread(
  subagent: EnvironmentThreadShell,
  threadByKey: ReadonlyMap<string, EnvironmentThreadShell>,
): EnvironmentThreadShell | null {
  const visited = new Set<string>([
    scopedThreadKey({ environmentId: subagent.environmentId, threadId: subagent.id }),
  ]);
  let current: EnvironmentThreadShell | null = subagent;
  let nearestFoundParent: EnvironmentThreadShell | null = null;

  while (current !== null) {
    const parentKey = directParentKeyOf(current);
    if (parentKey === null || visited.has(parentKey)) break;
    visited.add(parentKey);
    const parent = threadByKey.get(parentKey) ?? null;
    if (parent === null) break;
    nearestFoundParent = parent;
    if (!isSubagentLiveThread(parent)) {
      return parent;
    }
    current = parent;
  }

  return nearestFoundParent !== null && !isSubagentLiveThread(nearestFoundParent)
    ? nearestFoundParent
    : null;
}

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

function sortByPriorityAndUpdatedAt<
  T extends { readonly priority: LiveAgentPriority; readonly updatedAt: string },
>(items: T[]): T[] {
  return items.sort((left, right) => {
    const rankDiff = PRIORITY_RANK[left.priority] - PRIORITY_RANK[right.priority];
    if (rankDiff !== 0) return rankDiff;
    return right.updatedAt.localeCompare(left.updatedAt);
  });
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

export function buildLiveAgentsModel(
  threads: ReadonlyArray<EnvironmentThreadShell>,
): LiveAgentsModel {
  const threadByKey = new Map<string, EnvironmentThreadShell>();
  for (const thread of threads) {
    if (thread.archivedAt != null || thread.deletedAt != null) continue;
    threadByKey.set(
      scopedThreadKey({ environmentId: thread.environmentId, threadId: thread.id }),
      thread,
    );
  }

  const parentPriorityByKey = new Map<string, LiveAgentPriority | null>();
  const subagentsByParentKey = new Map<string, Array<LiveSubagentItem & { updatedAt: string }>>();
  const orphanSubagentsWithTs: Array<LiveSubagentItem & { updatedAt: string }> = [];
  const liveChildThreadKeys = new Set<string>();

  for (const thread of threadByKey.values()) {
    const priority = classifyLiveAgentPriority(thread);
    if (priority === null) continue;
    const key = scopedThreadKey({ environmentId: thread.environmentId, threadId: thread.id });

    if (!isSubagentLiveThread(thread)) {
      parentPriorityByKey.set(key, priority);
      continue;
    }

    liveChildThreadKeys.add(key);
    const rootParent = resolveRootParentThread(thread, threadByKey);
    const parentTitle = rootParent?.title.trim() || thread.delegatedFrom?.title.trim() || null;

    const item: LiveSubagentItem & { updatedAt: string } = {
      key: `thread:${key}`,
      kind: "thread",
      title: thread.title.trim(),
      priority,
      targetThread: thread,
      targetThreadKey: key,
      thread,
      threadKey: key,
      providerInstanceId: thread.runtime?.providerInstanceId ?? thread.modelSelection.instanceId,
      parentTitle,
      updatedAt: thread.updatedAt ?? "",
    };

    if (rootParent !== null) {
      const rootParentKey = scopedThreadKey({
        environmentId: rootParent.environmentId,
        threadId: rootParent.id,
      });
      if (!parentPriorityByKey.has(rootParentKey)) {
        parentPriorityByKey.set(rootParentKey, null);
      }
      const bucket = subagentsByParentKey.get(rootParentKey) ?? [];
      bucket.push(item);
      subagentsByParentKey.set(rootParentKey, bucket);
    } else {
      orphanSubagentsWithTs.push(item);
    }
  }

  // Also include inline background subagent tasks that do not have a live child thread shell.
  for (const thread of threadByKey.values()) {
    if (isSubagentLiveThread(thread)) continue;
    const tasks = thread.pendingBackgroundTasks ?? [];
    if (tasks.length === 0) continue;
    const parentKey = scopedThreadKey({ environmentId: thread.environmentId, threadId: thread.id });

    for (const task of tasks) {
      if (task.kind !== "subagent") continue;
      if (task.childThreadId != null) {
        const childKey = scopedThreadKey({
          environmentId: thread.environmentId,
          threadId: task.childThreadId,
        });
        if (liveChildThreadKeys.has(childKey)) continue;
      }

      if (!parentPriorityByKey.has(parentKey)) {
        parentPriorityByKey.set(parentKey, null);
      }
      const bucket = subagentsByParentKey.get(parentKey) ?? [];
      bucket.push({
        key: `task:${parentKey}:${task.taskId}`,
        kind: "task",
        title: task.description?.trim() ?? "",
        priority: task.needsUserAction === true ? "input" : "working",
        targetThread: thread,
        targetThreadKey: parentKey,
        thread: null,
        threadKey: null,
        providerInstanceId: task.providerInstanceId ?? null,
        parentTitle: thread.title.trim() || null,
        updatedAt: task.needsUserActionAt ?? thread.updatedAt ?? "",
      });
      subagentsByParentKey.set(parentKey, bucket);
    }
  }

  const groupsWithTs: Array<LiveAgentGroup & { priority: LiveAgentPriority; updatedAt: string }> =
    [];
  let subagentCount = 0;
  let attentionCount = 0;
  let subagentAttentionCount = 0;

  for (const [parentKey, parentPriority] of parentPriorityByKey) {
    const parent = threadByKey.get(parentKey);
    if (!parent) continue;
    const rawSubagents = sortByPriorityAndUpdatedAt(subagentsByParentKey.get(parentKey) ?? []);
    const subagents: LiveSubagentItem[] = rawSubagents.map(({ updatedAt: _u, ...rest }) => rest);
    subagentCount += subagents.length;

    let groupPriority: LiveAgentPriority = parentPriority ?? "working";
    if (parentPriority !== null && parentPriority !== "working") {
      attentionCount += 1;
    }
    let latestTs = parent.updatedAt ?? "";
    for (const sub of rawSubagents) {
      groupPriority = higherPriority(groupPriority, sub.priority);
      if (sub.priority !== "working") {
        attentionCount += 1;
        subagentAttentionCount += 1;
      }
      if (sub.updatedAt > latestTs) {
        latestTs = sub.updatedAt;
      }
    }

    groupsWithTs.push({
      parent,
      parentKey,
      parentPriority,
      groupPriority,
      subagents,
      priority: groupPriority,
      updatedAt: latestTs,
    });
  }

  sortByPriorityAndUpdatedAt(groupsWithTs);
  sortByPriorityAndUpdatedAt(orphanSubagentsWithTs);

  for (const orphan of orphanSubagentsWithTs) {
    subagentCount += 1;
    if (orphan.priority !== "working") {
      attentionCount += 1;
      subagentAttentionCount += 1;
    }
  }

  const groups: LiveAgentGroup[] = groupsWithTs.map(
    ({ priority: _p, updatedAt: _u, ...rest }) => rest,
  );
  const orphanSubagents: LiveSubagentItem[] = orphanSubagentsWithTs.map(
    ({ updatedAt: _u, ...rest }) => rest,
  );

  return {
    groups,
    orphanSubagents,
    mainThreadCount: groups.length,
    subagentCount,
    attentionCount,
    subagentAttentionCount,
  };
}

const ATTENTION_RANK: Record<AttentionQueueKind, number> = {
  approval: 0,
  input: 1,
  unseen: 2,
};

export function selectAttentionQueue(
  threads: ReadonlyArray<EnvironmentThreadShell>,
  nowIso: string = new Date().toISOString(),
  unreadExpiredBeforeMs = 0,
): readonly AttentionQueueEntry[] {
  const entries: Array<AttentionQueueEntry & { readonly updatedAt: string }> = [];
  for (const thread of threads) {
    if (thread.archivedAt != null || thread.deletedAt != null) continue;
    if (thread.settledOverride === "settled") continue;
    if (effectiveSnoozed(thread, { now: nowIso })) continue;
    const priority = classifyLiveAgentPriority(thread);
    let kind: AttentionQueueKind | null = null;
    if (priority === "approval") {
      kind = "approval";
    } else if (priority === "input") {
      kind = "input";
    } else if (
      !isSubagentLiveThread(thread) &&
      hasFreshUnseenCompletion(thread, unreadExpiredBeforeMs)
    ) {
      kind = "unseen";
    }
    if (kind === null) continue;
    entries.push({
      thread,
      threadKey: scopedThreadKey({ environmentId: thread.environmentId, threadId: thread.id }),
      kind,
      updatedAt: thread.updatedAt ?? "",
    });
  }

  entries.sort((left, right) => {
    const rankDiff = ATTENTION_RANK[left.kind] - ATTENTION_RANK[right.kind];
    if (rankDiff !== 0) return rankDiff;
    return right.updatedAt.localeCompare(left.updatedAt);
  });

  return entries.map(({ updatedAt: _u, ...entry }) => entry);
}

export function pickNextAttentionTarget(
  queue: ReadonlyArray<AttentionQueueEntry>,
  currentThreadKey: string | null,
): AttentionQueueEntry | null {
  if (queue.length === 0) return null;
  if (currentThreadKey === null) return queue[0]!;
  const currentIndex = queue.findIndex((entry) => entry.threadKey === currentThreadKey);
  if (currentIndex < 0) return queue[0]!;
  return queue[(currentIndex + 1) % queue.length]!;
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

import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { effectiveSnoozed } from "@t3tools/client-runtime/state/thread-settled";
import { visibleThreadPullRequests } from "@t3tools/client-runtime/thread-pull-requests";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { isDelegatedAppThread } from "@t3tools/contracts/orchestrationV2";

import { hasFreshUnseenCompletion } from "./unreadExpiry.logic";

export interface SidebarQuickFilterState {
  readonly needsYou: boolean;
  readonly hasPr: boolean;
  readonly environmentId: EnvironmentId | null;
}

export const EMPTY_SIDEBAR_QUICK_FILTERS: SidebarQuickFilterState = {
  needsYou: false,
  hasPr: false,
  environmentId: null,
};

export function hasActiveSidebarQuickFilters(filter: SidebarQuickFilterState): boolean {
  return filter.needsYou || filter.hasPr || filter.environmentId !== null;
}

export function threadNeedsAttention(
  thread: EnvironmentThreadShell,
  nowIso: string = new Date().toISOString(),
  unreadExpiredBeforeMs = 0,
): boolean {
  if (thread.archivedAt != null || thread.deletedAt != null) return false;
  if (thread.settledOverride === "settled") return false;
  if (effectiveSnoozed(thread, { now: nowIso })) return false;
  if (thread.hasPendingApprovals || thread.hasPendingUserInput) return true;
  if (
    isDelegatedAppThread({
      lineage: thread.lineage,
      delegatedFrom: thread.delegatedFrom ?? undefined,
    })
  ) {
    return false;
  }
  return hasFreshUnseenCompletion(thread, unreadExpiredBeforeMs);
}

export function threadHasOpenPullRequest(thread: EnvironmentThreadShell): boolean {
  if (thread.archivedAt != null || thread.deletedAt != null) return false;
  if (thread.settledOverride === "settled") return false;
  const visible = visibleThreadPullRequests(thread.pullRequests);
  return visible.some(
    (link) => link.snapshot?.state === undefined || link.snapshot.state === "open",
  );
}

export function applySidebarQuickFilters(
  threads: ReadonlyArray<EnvironmentThreadShell>,
  filter: SidebarQuickFilterState,
  nowIso: string = new Date().toISOString(),
  unreadExpiredBeforeMs = 0,
): ReadonlyArray<EnvironmentThreadShell> {
  if (!hasActiveSidebarQuickFilters(filter)) return threads;
  return threads.filter((thread) => {
    if (filter.environmentId !== null && thread.environmentId !== filter.environmentId) {
      return false;
    }
    if (filter.needsYou && !threadNeedsAttention(thread, nowIso, unreadExpiredBeforeMs)) {
      return false;
    }
    if (filter.hasPr && !threadHasOpenPullRequest(thread)) {
      return false;
    }
    return true;
  });
}

/** Shorten machine labels like "Mihai's MBP" -> "MBP" or "yg-ai-workstation" -> "workstation" for compact filter chips. */
export function compactMachineChipLabel(label: string): string {
  const trimmed = label.trim();
  const possessiveMatch = /^[^']+'s\s+(.+)$/i.exec(trimmed);
  if (possessiveMatch?.[1]) {
    const owned = possessiveMatch[1].trim();
    if (owned.length > 0) return owned.length <= 14 ? owned : `${owned.slice(0, 13).trimEnd()}…`;
  }
  if (trimmed.length <= 12) return trimmed;
  const hyphenParts = trimmed.split("-").filter(Boolean);
  if (hyphenParts.length >= 2) {
    const tail = hyphenParts[hyphenParts.length - 1]!;
    if (tail.length >= 4 && tail.length <= 14) return tail;
  }
  return `${trimmed.slice(0, 11).trimEnd()}…`;
}

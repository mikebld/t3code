import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";

export const MAX_SPLIT_PANES = 3;
export const MIN_SPLIT_PANE_RATIO = 0.2;

export interface SplitGroup {
  readonly threads: readonly ScopedThreadRef[];
  readonly ratios: readonly number[];
}

export interface ActiveSplitGroup {
  readonly group: SplitGroup;
  readonly primaryIndex: number;
}

export type WorkspaceSplitDropAction =
  | { readonly kind: "noop" }
  | { readonly kind: "insert"; readonly threadRef: ScopedThreadRef; readonly insertIndex: number }
  | { readonly kind: "replace"; readonly threadRef: ScopedThreadRef; readonly targetIndex: number }
  | { readonly kind: "move"; readonly threadRef: ScopedThreadRef; readonly toIndex: number };

export type SplitAltClickAction =
  | { readonly kind: "noop" }
  | { readonly kind: "navigate"; readonly threadRef: ScopedThreadRef }
  | { readonly kind: "insert"; readonly threadRef: ScopedThreadRef }
  | { readonly kind: "remove"; readonly threadRef: ScopedThreadRef };

export type SplitThreadTargetAction =
  | { readonly kind: "noop" }
  | {
      readonly kind: "insert";
      readonly anchorRef: ScopedThreadRef;
      readonly incomingRef: ScopedThreadRef;
      readonly insertIndex: number;
      readonly navigateTo: ScopedThreadRef | null;
    }
  | {
      readonly kind: "replace";
      readonly targetRef: ScopedThreadRef;
      readonly replacementRef: ScopedThreadRef;
      readonly navigateTo: ScopedThreadRef | null;
    }
  | {
      readonly kind: "move";
      readonly threadRef: ScopedThreadRef;
      readonly toIndex: number;
    }
  | {
      readonly kind: "focus";
      readonly threadRef: ScopedThreadRef;
    };

export type SplitShortcutAction =
  | "close-active"
  | "rotate"
  | "broadcast"
  | "focus-prev"
  | "focus-next";

export function equalSplitRatios(count: number): readonly number[] {
  if (count <= 1) return [1];
  const each = 1 / count;
  return Array.from({ length: count }, () => each);
}

export function normalizeSplitRatios(ratios: readonly number[], count: number): readonly number[] {
  if (count <= 1) return [1];
  if (ratios.length !== count) return equalSplitRatios(count);
  const clamped = ratios.map((value) =>
    Number.isFinite(value) ? Math.max(MIN_SPLIT_PANE_RATIO, value) : 1 / count,
  );
  const sum = clamped.reduce((acc, value) => acc + value, 0);
  if (sum <= 0) return equalSplitRatios(count);
  return clamped.map((value) => value / sum);
}

/**
 * Adjusts divider `dividerIndex` (between pane `dividerIndex` and `dividerIndex + 1`)
 * so that the cumulative offset up to the divider matches `targetOffset` (in 0..1),
 * keeping all non-adjacent panes at their existing ratios.
 */
export function resizeSplitDivider(
  ratios: readonly number[],
  dividerIndex: number,
  targetOffset: number,
): readonly number[] {
  const count = ratios.length;
  if (count < 2 || dividerIndex < 0 || dividerIndex >= count - 1) return ratios;
  const normalized = normalizeSplitRatios(ratios, count);
  if (!Number.isFinite(targetOffset)) return normalized;

  let prefixBefore = 0;
  for (let index = 0; index < dividerIndex; index += 1) {
    prefixBefore += normalized[index]!;
  }
  const combined = normalized[dividerIndex]! + normalized[dividerIndex + 1]!;
  const minLeft = Math.min(MIN_SPLIT_PANE_RATIO, combined / 2);
  const maxLeft = combined - minLeft;
  const nextLeft = Math.min(maxLeft, Math.max(minLeft, targetOffset - prefixBefore));
  const nextRight = combined - nextLeft;

  return normalized.map((value, index) => {
    if (index === dividerIndex) return nextLeft;
    if (index === dividerIndex + 1) return nextRight;
    return value;
  });
}

function sameThread(a: ScopedThreadRef | null, b: ScopedThreadRef | null): boolean {
  return a !== null && b !== null && scopedThreadKey(a) === scopedThreadKey(b);
}

export function splitGroupKey(group: SplitGroup): string {
  return group.threads.map(scopedThreadKey).join("|");
}

export function groupContainsThread(group: SplitGroup, threadRef: ScopedThreadRef): boolean {
  return group.threads.some((member) => sameThread(member, threadRef));
}

export function findSplitGroupForThread(
  groups: readonly SplitGroup[],
  threadRef: ScopedThreadRef | null,
): SplitGroup | null {
  if (threadRef === null) return null;
  return groups.find((group) => groupContainsThread(group, threadRef)) ?? null;
}

export function resolveActiveSplitGroup(
  groups: readonly SplitGroup[],
  primaryRef: ScopedThreadRef | null,
): ActiveSplitGroup | null {
  if (primaryRef === null) return null;
  const group = findSplitGroupForThread(groups, primaryRef);
  if (group === null || group.threads.length < 2) return null;
  const primaryIndex = group.threads.findIndex((member) => sameThread(member, primaryRef));
  if (primaryIndex < 0) return null;
  return {
    group: {
      threads: group.threads,
      ratios: normalizeSplitRatios(group.ratios, group.threads.length),
    },
    primaryIndex,
  };
}

/** Removes a single thread from its split group; drops the group if fewer than 2 threads remain. */
export function removeThreadFromSplitGroups(
  groups: readonly SplitGroup[],
  threadRef: ScopedThreadRef,
): readonly SplitGroup[] {
  const next: SplitGroup[] = [];
  for (const group of groups) {
    if (!groupContainsThread(group, threadRef)) {
      next.push(group);
      continue;
    }
    const remaining = group.threads.filter((member) => !sameThread(member, threadRef));
    if (remaining.length >= 2) {
      next.push({
        threads: remaining,
        ratios: equalSplitRatios(remaining.length),
      });
    }
  }
  return next;
}

/** Dissolves the entire split group containing `threadRef`. */
export function dissolveSplitGroupForThread(
  groups: readonly SplitGroup[],
  threadRef: ScopedThreadRef,
): readonly SplitGroup[] {
  return groups.filter((group) => !groupContainsThread(group, threadRef));
}

/**
 * Inserts `incomingRef` into `anchorRef`'s split group (creating a 2-pane group if standalone,
 * expanding a 2-pane group to 3 panes, or replacing the target index when already at 3 panes).
 */
export function insertThreadIntoSplitGroups(
  groups: readonly SplitGroup[],
  anchorRef: ScopedThreadRef,
  incomingRef: ScopedThreadRef,
  insertIndex?: number,
): readonly SplitGroup[] {
  if (sameThread(anchorRef, incomingRef)) return groups;

  const anchorGroup = findSplitGroupForThread(groups, anchorRef);
  if (anchorGroup !== null && groupContainsThread(anchorGroup, incomingRef)) {
    const targetIndex = Math.min(
      anchorGroup.threads.length - 1,
      Math.max(0, insertIndex ?? anchorGroup.threads.length - 1),
    );
    return movePaneInSplitGroup(groups, incomingRef, targetIndex);
  }

  // First detach incomingRef from any other split group so a thread lives in at most one group.
  const withoutIncoming = removeThreadFromSplitGroups(groups, incomingRef);
  const existingAnchorGroup = findSplitGroupForThread(withoutIncoming, anchorRef);

  if (existingAnchorGroup === null) {
    const threads = insertIndex === 0 ? [incomingRef, anchorRef] : [anchorRef, incomingRef];
    return [{ threads, ratios: equalSplitRatios(2) }, ...withoutIncoming];
  }

  const remainingGroups = withoutIncoming.filter((group) => group !== existingAnchorGroup);

  if (existingAnchorGroup.threads.length < MAX_SPLIT_PANES) {
    const clampedIndex = Math.min(
      existingAnchorGroup.threads.length,
      Math.max(0, insertIndex ?? existingAnchorGroup.threads.length),
    );
    const nextThreads = [
      ...existingAnchorGroup.threads.slice(0, clampedIndex),
      incomingRef,
      ...existingAnchorGroup.threads.slice(clampedIndex),
    ];
    return [
      { threads: nextThreads, ratios: equalSplitRatios(nextThreads.length) },
      ...remainingGroups,
    ];
  }

  const replaceIndex = Math.min(
    existingAnchorGroup.threads.length - 1,
    Math.max(0, insertIndex ?? existingAnchorGroup.threads.length - 1),
  );
  const nextThreads = existingAnchorGroup.threads.map((member, index) =>
    index === replaceIndex ? incomingRef : member,
  );
  return [
    {
      threads: nextThreads,
      ratios: normalizeSplitRatios(existingAnchorGroup.ratios, nextThreads.length),
    },
    ...remainingGroups,
  ];
}

export function replacePaneInSplitGroups(
  groups: readonly SplitGroup[],
  targetRef: ScopedThreadRef,
  replacementRef: ScopedThreadRef,
): readonly SplitGroup[] {
  if (sameThread(targetRef, replacementRef)) return groups;
  const targetGroup = findSplitGroupForThread(groups, targetRef);
  if (targetGroup === null) return groups;
  if (groupContainsThread(targetGroup, replacementRef)) {
    const targetIndex = targetGroup.threads.findIndex((member) => sameThread(member, targetRef));
    return movePaneInSplitGroup(groups, replacementRef, targetIndex);
  }
  const withoutReplacement = removeThreadFromSplitGroups(groups, replacementRef);
  return withoutReplacement.map((group) => {
    if (!groupContainsThread(group, targetRef)) return group;
    return {
      threads: group.threads.map((member) =>
        sameThread(member, targetRef) ? replacementRef : member,
      ),
      ratios: normalizeSplitRatios(group.ratios, group.threads.length),
    };
  });
}

export function movePaneInSplitGroup(
  groups: readonly SplitGroup[],
  threadRef: ScopedThreadRef,
  toIndex: number,
): readonly SplitGroup[] {
  return groups.map((group) => {
    const fromIndex = group.threads.findIndex((member) => sameThread(member, threadRef));
    if (fromIndex < 0) return group;
    const clampedTo = Math.min(group.threads.length - 1, Math.max(0, toIndex));
    if (fromIndex === clampedTo) return group;
    const nextThreads = [...group.threads];
    const [moved] = nextThreads.splice(fromIndex, 1);
    if (!moved) return group;
    nextThreads.splice(clampedTo, 0, moved);
    return {
      threads: nextThreads,
      ratios: normalizeSplitRatios(group.ratios, nextThreads.length),
    };
  });
}

/** Swaps a 2-pane split or rotates a 3-pane split `[A, B, C] -> [B, C, A]`. */
export function rotateSplitGroupForThread(
  groups: readonly SplitGroup[],
  threadRef: ScopedThreadRef,
): readonly SplitGroup[] {
  return groups.map((group) => {
    if (!groupContainsThread(group, threadRef) || group.threads.length < 2) return group;
    const [first, ...rest] = group.threads;
    if (!first) return group;
    const nextThreads = [...rest, first];
    return {
      threads: nextThreads,
      ratios: normalizeSplitRatios(group.ratios, nextThreads.length),
    };
  });
}

export function updateSplitGroupRatios(
  groups: readonly SplitGroup[],
  threadRef: ScopedThreadRef,
  nextRatios: readonly number[],
): readonly SplitGroup[] {
  return groups.map((group) => {
    if (!groupContainsThread(group, threadRef)) return group;
    return {
      threads: group.threads,
      ratios: normalizeSplitRatios(nextRatios, group.threads.length),
    };
  });
}

export interface PartitionedSidebarSplitGroups {
  readonly topLevelGroups: readonly SplitGroup[];
  readonly groupsByFolderKey: ReadonlyMap<string, readonly SplitGroup[]>;
  readonly groupedThreadKeysByFolderKey: ReadonlyMap<string, ReadonlySet<string>>;
}

/**
 * Places a split group inside its project folder when every thread in the group lives in the same
 * folder, and keeps cross-project (or flat-list) groups in the top-level Split block.
 */
export function partitionSidebarSplitGroups(
  groups: readonly SplitGroup[],
  folderKeyByThreadKey: ReadonlyMap<string, string>,
): PartitionedSidebarSplitGroups {
  const topLevelGroups: SplitGroup[] = [];
  const groupsByFolderKey = new Map<string, SplitGroup[]>();
  const groupedThreadKeysByFolderKey = new Map<string, Set<string>>();

  for (const group of groups) {
    const keys = group.threads.map(scopedThreadKey);
    const firstFolder = keys[0] !== undefined ? folderKeyByThreadKey.get(keys[0]) : undefined;
    const allSameFolder =
      firstFolder !== undefined &&
      keys.every((key) => folderKeyByThreadKey.get(key) === firstFolder);

    if (allSameFolder) {
      const folderGroups = groupsByFolderKey.get(firstFolder);
      if (folderGroups) folderGroups.push(group);
      else groupsByFolderKey.set(firstFolder, [group]);

      const groupedKeys = groupedThreadKeysByFolderKey.get(firstFolder) ?? new Set<string>();
      for (const key of keys) groupedKeys.add(key);
      groupedThreadKeysByFolderKey.set(firstFolder, groupedKeys);
    } else {
      topLevelGroups.push(group);
    }
  }

  return {
    topLevelGroups,
    groupsByFolderKey,
    groupedThreadKeysByFolderKey,
  };
}

function resolvePaneIndexAtOffset(ratios: readonly number[], offset: number): number {
  let acc = 0;
  for (let index = 0; index < ratios.length; index += 1) {
    acc += ratios[index]!;
    if (offset < acc || index === ratios.length - 1) return index;
  }
  return ratios.length - 1;
}

export function resolveWorkspaceSplitDropAction(input: {
  readonly point: { readonly x: number; readonly y: number };
  readonly rect: {
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
  };
  readonly draggedRef: ScopedThreadRef;
  readonly primaryRef: ScopedThreadRef | null;
  readonly activeGroup: SplitGroup | null;
}): WorkspaceSplitDropAction {
  const { point, rect, draggedRef, primaryRef, activeGroup } = input;
  if (primaryRef === null || rect.width <= 0 || rect.height <= 0) return { kind: "noop" };
  if (
    point.x < rect.left ||
    point.x > rect.left + rect.width ||
    point.y < rect.top ||
    point.y > rect.top + rect.height
  ) {
    return { kind: "noop" };
  }

  const offset = (point.x - rect.left) / rect.width;

  if (activeGroup === null) {
    if (sameThread(draggedRef, primaryRef)) return { kind: "noop" };
    return {
      kind: "insert",
      threadRef: draggedRef,
      insertIndex: offset < 0.5 ? 0 : 1,
    };
  }

  const ratios = normalizeSplitRatios(activeGroup.ratios, activeGroup.threads.length);
  const existingIndex = activeGroup.threads.findIndex((member) => sameThread(member, draggedRef));
  if (existingIndex >= 0) {
    const targetIndex = resolvePaneIndexAtOffset(ratios, offset);
    if (targetIndex === existingIndex) return { kind: "noop" };
    return { kind: "move", threadRef: draggedRef, toIndex: targetIndex };
  }

  if (activeGroup.threads.length < MAX_SPLIT_PANES) {
    // 2-pane split: left / middle / right third inserts the 3rd pane cleanly.
    const insertIndex = offset < 1 / 3 ? 0 : offset < 2 / 3 ? 1 : 2;
    return { kind: "insert", threadRef: draggedRef, insertIndex };
  }

  // Already at 3 panes: replace the hovered pane.
  return {
    kind: "replace",
    threadRef: draggedRef,
    targetIndex: resolvePaneIndexAtOffset(ratios, offset),
  };
}

export function resolveSplitActionOnAltClick(input: {
  readonly clickedRef: ScopedThreadRef;
  readonly primaryRef: ScopedThreadRef | null;
  readonly activeGroup: SplitGroup | null;
}): SplitAltClickAction {
  const { clickedRef, primaryRef, activeGroup } = input;
  if (primaryRef === null) {
    return { kind: "navigate", threadRef: clickedRef };
  }
  if (sameThread(clickedRef, primaryRef)) {
    return { kind: "noop" };
  }
  if (activeGroup !== null && groupContainsThread(activeGroup, clickedRef)) {
    return { kind: "remove", threadRef: clickedRef };
  }
  return { kind: "insert", threadRef: clickedRef };
}

export function resolveThreadOnThreadSplitDrop(input: {
  readonly draggedRef: ScopedThreadRef;
  readonly targetRef: ScopedThreadRef;
  readonly primaryRef: ScopedThreadRef | null;
  readonly groups: readonly SplitGroup[];
  readonly reorderWithinSameGroup?: boolean;
}): SplitThreadTargetAction {
  const { draggedRef, targetRef, primaryRef, groups, reorderWithinSameGroup = false } = input;
  if (sameThread(draggedRef, targetRef)) return { kind: "noop" };

  const targetGroup = findSplitGroupForThread(groups, targetRef);
  if (targetGroup !== null && groupContainsThread(targetGroup, draggedRef)) {
    if (reorderWithinSameGroup) {
      const targetIndex = targetGroup.threads.findIndex((member) => sameThread(member, targetRef));
      if (targetIndex >= 0) {
        return { kind: "move", threadRef: draggedRef, toIndex: targetIndex };
      }
    }
    const alreadyViewing = primaryRef !== null && groupContainsThread(targetGroup, primaryRef);
    return alreadyViewing ? { kind: "noop" } : { kind: "focus", threadRef: targetRef };
  }

  // Dropping onto an existing 2-pane split group expands it to 3 panes.
  if (targetGroup !== null && targetGroup.threads.length < MAX_SPLIT_PANES) {
    const alreadyViewing =
      primaryRef !== null &&
      (groupContainsThread(targetGroup, primaryRef) || sameThread(draggedRef, primaryRef));
    return {
      kind: "insert",
      anchorRef: targetRef,
      incomingRef: draggedRef,
      insertIndex: targetGroup.threads.length,
      navigateTo: alreadyViewing ? null : targetRef,
    };
  }

  // Dropping onto a full 3-pane group replaces the hovered thread.
  if (targetGroup !== null && targetGroup.threads.length >= MAX_SPLIT_PANES) {
    const targetIsPrimary = sameThread(targetRef, primaryRef);
    const viewingOtherInGroup =
      primaryRef !== null && groupContainsThread(targetGroup, primaryRef) && !targetIsPrimary;
    return {
      kind: "replace",
      targetRef,
      replacementRef: draggedRef,
      navigateTo: viewingOtherInGroup
        ? null
        : replacementNavigateTarget(targetIsPrimary, draggedRef),
    };
  }

  // Target is standalone: pair them (preserving whichever is currently primary to avoid remounting).
  if (sameThread(draggedRef, primaryRef)) {
    return {
      kind: "insert",
      anchorRef: draggedRef,
      incomingRef: targetRef,
      insertIndex: 1,
      navigateTo: null,
    };
  }
  if (sameThread(targetRef, primaryRef)) {
    return {
      kind: "insert",
      anchorRef: targetRef,
      incomingRef: draggedRef,
      insertIndex: 1,
      navigateTo: null,
    };
  }
  return {
    kind: "insert",
    anchorRef: targetRef,
    incomingRef: draggedRef,
    insertIndex: 1,
    navigateTo: targetRef,
  };
}

function replacementNavigateTarget(
  targetIsPrimary: boolean,
  replacementRef: ScopedThreadRef,
): ScopedThreadRef {
  return targetIsPrimary ? replacementRef : replacementRef;
}

export function resolveSplitShortcut(
  event: {
    readonly code: string;
    readonly key: string;
    readonly metaKey: boolean;
    readonly ctrlKey: boolean;
    readonly altKey: boolean;
    readonly shiftKey: boolean;
  },
  isMac: boolean,
): SplitShortcutAction | null {
  const mod = isMac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
  if (!mod) return null;

  if (event.altKey && !event.shiftKey && event.code === "Backslash") return "broadcast";
  if (!event.altKey && (event.code === "Backslash" || event.key === "\\" || event.key === "|")) {
    return event.shiftKey ? "rotate" : "close-active";
  }

  if (event.altKey && !event.shiftKey) {
    if (event.key === "ArrowLeft") return "focus-prev";
    if (event.key === "ArrowRight") return "focus-next";
  }

  return null;
}

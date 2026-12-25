import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import * as Schema from "effect/Schema";
import { useSyncExternalStore } from "react";

import type { DraftId } from "./composerDraftStore";
import { getLocalStorageItem, setLocalStorageItem } from "./hooks/useLocalStorage";
import {
  dissolveSplitGroupForThread,
  equalSplitRatios,
  findSplitGroupForThread,
  insertThreadIntoSplitGroups,
  movePaneInSplitGroup,
  normalizeSplitRatios,
  removeThreadFromSplitGroups,
  replacePaneInSplitGroups,
  resizeSplitDivider,
  rotateSplitGroupForThread,
  updateSplitGroupRatios,
  type SplitGroup,
  type WorkspaceSplitDropAction,
} from "./splitThreadStore.logic";

const LEGACY_SPLIT_RATIO_STORAGE_KEY = "t3code:split-pane-ratio:v1";
const LEGACY_SPLIT_PAIRS_STORAGE_KEY = "t3code:split-thread-pairs:v1";
const SPLIT_GROUPS_STORAGE_KEY = "t3code:split-thread-groups:v2";

const PersistedSplitThreadRefSchema = Schema.Struct({
  environmentId: EnvironmentId,
  threadId: ThreadId,
});

const PersistedLegacyPairsSchema = Schema.Array(
  Schema.Struct({
    left: PersistedSplitThreadRefSchema,
    right: PersistedSplitThreadRefSchema,
  }),
);

const PersistedSplitGroupsSchema = Schema.Array(
  Schema.Struct({
    threads: Schema.Array(PersistedSplitThreadRefSchema),
    ratios: Schema.Array(Schema.Finite),
  }),
);

export type SplitDragPreview =
  | { readonly kind: "insert"; readonly insertIndex: number; readonly title: string }
  | { readonly kind: "replace"; readonly targetIndex: number; readonly title: string }
  | { readonly kind: "move"; readonly toIndex: number; readonly title: string };

export interface PendingDraftSplit {
  readonly draftId: DraftId;
  readonly anchorRef: ScopedThreadRef;
  readonly promisedRef: ScopedThreadRef;
}

export interface SplitThreadSnapshot {
  readonly groups: readonly SplitGroup[];
  readonly dragPreview: SplitDragPreview | null;
  readonly pendingDraftSplit: PendingDraftSplit | null;
}

export interface SplitWorkspaceHandler {
  readonly getPrimaryRef: () => ScopedThreadRef | null;
  readonly replacePrimary: (threadRef: ScopedThreadRef) => void;
}

function readInitialSplitGroups(): readonly SplitGroup[] {
  try {
    const v2 = getLocalStorageItem(SPLIT_GROUPS_STORAGE_KEY, PersistedSplitGroupsSchema);
    if (v2 !== null) {
      return v2
        .filter((group) => group.threads.length >= 2)
        .map((group) => ({
          threads: group.threads,
          ratios: normalizeSplitRatios(group.ratios, group.threads.length),
        }));
    }
    const legacyPairs = getLocalStorageItem(
      LEGACY_SPLIT_PAIRS_STORAGE_KEY,
      PersistedLegacyPairsSchema,
    );
    if (legacyPairs === null || legacyPairs.length === 0) return [];
    const legacyRatio = getLocalStorageItem(LEGACY_SPLIT_RATIO_STORAGE_KEY, Schema.Finite) ?? 0.5;
    const ratios = normalizeSplitRatios([legacyRatio, 1 - legacyRatio], 2);
    const migrated: SplitGroup[] = legacyPairs.map((pair) => ({
      threads: [pair.left, pair.right],
      ratios,
    }));
    persistSplitGroups(migrated);
    return migrated;
  } catch {
    return [];
  }
}

function persistSplitGroups(groups: readonly SplitGroup[]) {
  try {
    setLocalStorageItem(SPLIT_GROUPS_STORAGE_KEY, groups, PersistedSplitGroupsSchema);
  } catch {
    // Ignore storage write failures in restricted environments.
  }
}

let snapshot: SplitThreadSnapshot = {
  groups: readInitialSplitGroups(),
  dragPreview: null,
  pendingDraftSplit: null,
};

let workspaceHandler: SplitWorkspaceHandler | null = null;
const listeners = new Set<() => void>();

function emit(next: SplitThreadSnapshot) {
  snapshot = next;
  for (const listener of listeners) listener();
}

export function getSplitThreadSnapshot(): SplitThreadSnapshot {
  return snapshot;
}

export function useSplitThreadState(): SplitThreadSnapshot {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => snapshot,
    () => snapshot,
  );
}

export function insertSplitThread(
  anchorRef: ScopedThreadRef,
  incomingRef: ScopedThreadRef,
  insertIndex?: number,
) {
  const nextGroups = insertThreadIntoSplitGroups(
    snapshot.groups,
    anchorRef,
    incomingRef,
    insertIndex,
  );
  persistSplitGroups(nextGroups);
  emit({
    ...snapshot,
    groups: nextGroups,
    dragPreview: null,
  });
}

export function replaceSplitPane(targetRef: ScopedThreadRef, replacementRef: ScopedThreadRef) {
  const nextGroups = replacePaneInSplitGroups(snapshot.groups, targetRef, replacementRef);
  persistSplitGroups(nextGroups);
  emit({
    ...snapshot,
    groups: nextGroups,
    dragPreview: null,
  });
}

export function moveSplitPane(threadRef: ScopedThreadRef, toIndex: number) {
  const nextGroups = movePaneInSplitGroup(snapshot.groups, threadRef, toIndex);
  persistSplitGroups(nextGroups);
  emit({
    ...snapshot,
    groups: nextGroups,
    dragPreview: null,
  });
}

export function rotateSplitGroup(threadRef: ScopedThreadRef) {
  const nextGroups = rotateSplitGroupForThread(snapshot.groups, threadRef);
  persistSplitGroups(nextGroups);
  emit({
    ...snapshot,
    groups: nextGroups,
    dragPreview: null,
  });
}

/** Removes only `threadRef` from its split group (3 -> 2 panes, or 2 -> single pane). */
export function removeThreadFromSplit(threadRef: ScopedThreadRef) {
  const nextGroups = removeThreadFromSplitGroups(snapshot.groups, threadRef);
  if (nextGroups === snapshot.groups && snapshot.dragPreview === null) return;
  persistSplitGroups(nextGroups);
  emit({
    ...snapshot,
    groups: nextGroups,
    dragPreview: null,
  });
}

/** Dissolves the entire split group containing `threadRef`. */
export function dissolveSplitGroup(threadRef: ScopedThreadRef) {
  const nextGroups = dissolveSplitGroupForThread(snapshot.groups, threadRef);
  if (nextGroups.length === snapshot.groups.length && snapshot.dragPreview === null) return;
  persistSplitGroups(nextGroups);
  emit({
    ...snapshot,
    groups: nextGroups,
    dragPreview: null,
  });
}

export function resizeSplitGroupDivider(
  threadRef: ScopedThreadRef,
  dividerIndex: number,
  targetOffset: number,
) {
  const group = findSplitGroupForThread(snapshot.groups, threadRef);
  if (group === null) return;
  const nextRatios = resizeSplitDivider(group.ratios, dividerIndex, targetOffset);
  const nextGroups = updateSplitGroupRatios(snapshot.groups, threadRef, nextRatios);
  persistSplitGroups(nextGroups);
  emit({
    ...snapshot,
    groups: nextGroups,
  });
}

export function resetSplitGroupRatios(threadRef: ScopedThreadRef) {
  const group = findSplitGroupForThread(snapshot.groups, threadRef);
  if (group === null) return;
  const nextGroups = updateSplitGroupRatios(
    snapshot.groups,
    threadRef,
    equalSplitRatios(group.threads.length),
  );
  persistSplitGroups(nextGroups);
  emit({
    ...snapshot,
    groups: nextGroups,
  });
}

export function setPendingDraftSplit(pending: PendingDraftSplit | null) {
  if (
    snapshot.pendingDraftSplit?.draftId === pending?.draftId &&
    (pending === null ||
      scopedThreadKey(snapshot.pendingDraftSplit!.anchorRef) === scopedThreadKey(pending.anchorRef))
  ) {
    return;
  }
  emit({
    ...snapshot,
    pendingDraftSplit: pending,
    dragPreview: null,
  });
}

export function promotePendingDraftSplit(promotedRef: ScopedThreadRef) {
  const pending = snapshot.pendingDraftSplit;
  if (pending === null) return;
  if (scopedThreadKey(pending.promisedRef) !== scopedThreadKey(promotedRef)) return;
  const nextGroups = insertThreadIntoSplitGroups(snapshot.groups, pending.anchorRef, promotedRef);
  persistSplitGroups(nextGroups);
  emit({
    ...snapshot,
    groups: nextGroups,
    pendingDraftSplit: null,
    dragPreview: null,
  });
}

export function previewFromWorkspaceDropAction(
  action: WorkspaceSplitDropAction,
  title: string,
): SplitDragPreview | null {
  switch (action.kind) {
    case "noop":
      return null;
    case "insert":
      return { kind: "insert", insertIndex: action.insertIndex, title };
    case "replace":
      return { kind: "replace", targetIndex: action.targetIndex, title };
    case "move":
      return { kind: "move", toIndex: action.toIndex, title };
  }
}

export function setSplitDragPreview(preview: SplitDragPreview | null) {
  const current = snapshot.dragPreview;
  if (current === preview) return;
  if (
    current !== null &&
    preview !== null &&
    current.kind === preview.kind &&
    current.title === preview.title &&
    ((current.kind === "insert" &&
      preview.kind === "insert" &&
      current.insertIndex === preview.insertIndex) ||
      (current.kind === "replace" &&
        preview.kind === "replace" &&
        current.targetIndex === preview.targetIndex) ||
      (current.kind === "move" && preview.kind === "move" && current.toIndex === preview.toIndex))
  ) {
    return;
  }
  emit({
    ...snapshot,
    dragPreview: preview,
  });
}

export function clearSplitDragPreview() {
  setSplitDragPreview(null);
}

export function registerSplitWorkspaceHandler(handler: SplitWorkspaceHandler): () => void {
  workspaceHandler = handler;
  return () => {
    if (workspaceHandler === handler) {
      workspaceHandler = null;
    }
  };
}

export function getSplitWorkspaceHandler(): SplitWorkspaceHandler | null {
  return workspaceHandler;
}

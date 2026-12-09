import { EnvironmentId, type ScopedThreadRef, ThreadId } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { useSyncExternalStore } from "react";

import { getLocalStorageItem, setLocalStorageItem } from "./hooks/useLocalStorage";
import {
  clampSplitRatio,
  DEFAULT_SPLIT_RATIO,
  removeSplitPairForThread,
  replacePrimaryInSplitPairs,
  swapSplitPairForThread,
  upsertSplitPair,
  type SplitDropAction,
  type SplitPair,
  type SplitSide,
} from "./splitThreadStore.logic";

const SPLIT_RATIO_STORAGE_KEY = "t3code:split-pane-ratio:v1";
const SPLIT_PAIRS_STORAGE_KEY = "t3code:split-thread-pairs:v1";

const PersistedSplitThreadRefSchema = Schema.Struct({
  environmentId: EnvironmentId,
  threadId: ThreadId,
});

const PersistedSplitPairsSchema = Schema.Array(
  Schema.Struct({
    left: PersistedSplitThreadRefSchema,
    right: PersistedSplitThreadRefSchema,
  }),
);

export interface SplitDragPreview {
  readonly side: SplitSide;
  readonly action: Exclude<SplitDropAction["kind"], "noop">;
  readonly title: string;
}

export interface SplitThreadSnapshot {
  readonly pairs: readonly SplitPair[];
  readonly ratio: number;
  readonly dragPreview: SplitDragPreview | null;
}

export interface SplitWorkspaceHandler {
  readonly getPrimaryRef: () => ScopedThreadRef | null;
  readonly replacePrimary: (threadRef: ScopedThreadRef) => void;
}

function readInitialSplitRatio(): number {
  try {
    const stored = getLocalStorageItem(SPLIT_RATIO_STORAGE_KEY, Schema.Finite);
    return stored === null ? DEFAULT_SPLIT_RATIO : clampSplitRatio(stored);
  } catch {
    return DEFAULT_SPLIT_RATIO;
  }
}

function readInitialSplitPairs(): readonly SplitPair[] {
  try {
    return getLocalStorageItem(SPLIT_PAIRS_STORAGE_KEY, PersistedSplitPairsSchema) ?? [];
  } catch {
    return [];
  }
}

function persistSplitRatio(ratio: number) {
  try {
    setLocalStorageItem(SPLIT_RATIO_STORAGE_KEY, ratio, Schema.Finite);
  } catch {
    // Ignore storage write failures in restricted environments.
  }
}

function persistSplitPairs(pairs: readonly SplitPair[]) {
  try {
    setLocalStorageItem(SPLIT_PAIRS_STORAGE_KEY, pairs, PersistedSplitPairsSchema);
  } catch {
    // Ignore storage write failures in restricted environments.
  }
}

let snapshot: SplitThreadSnapshot = {
  pairs: readInitialSplitPairs(),
  ratio: readInitialSplitRatio(),
  dragPreview: null,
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

export function pairSplitThreads(
  primaryRef: ScopedThreadRef,
  otherRef: ScopedThreadRef,
  otherSide: SplitSide,
) {
  const nextPairs = upsertSplitPair(snapshot.pairs, primaryRef, otherRef, otherSide);
  persistSplitPairs(nextPairs);
  emit({
    ...snapshot,
    pairs: nextPairs,
    dragPreview: null,
  });
}

export function replacePrimaryInSplit(
  primaryRef: ScopedThreadRef,
  nextPrimaryRef: ScopedThreadRef,
) {
  const nextPairs = replacePrimaryInSplitPairs(snapshot.pairs, primaryRef, nextPrimaryRef);
  persistSplitPairs(nextPairs);
  emit({
    ...snapshot,
    pairs: nextPairs,
    dragPreview: null,
  });
}

export function unpairSplitThread(threadRef: ScopedThreadRef) {
  const nextPairs = removeSplitPairForThread(snapshot.pairs, threadRef);
  if (nextPairs.length === snapshot.pairs.length && snapshot.dragPreview === null) return;
  persistSplitPairs(nextPairs);
  emit({
    ...snapshot,
    pairs: nextPairs,
    dragPreview: null,
  });
}

export function swapSplitPair(threadRef: ScopedThreadRef) {
  const nextPairs = swapSplitPairForThread(snapshot.pairs, threadRef);
  persistSplitPairs(nextPairs);
  emit({
    ...snapshot,
    pairs: nextPairs,
    dragPreview: null,
  });
}

export function setSplitRatio(nextRatio: number) {
  const clamped = clampSplitRatio(nextRatio);
  if (clamped === snapshot.ratio) return;
  persistSplitRatio(clamped);
  emit({
    ...snapshot,
    ratio: clamped,
  });
}

export function resetSplitRatio() {
  setSplitRatio(DEFAULT_SPLIT_RATIO);
}

export function setSplitDragPreview(preview: SplitDragPreview | null) {
  const current = snapshot.dragPreview;
  if (
    current === preview ||
    (current !== null &&
      preview !== null &&
      current.side === preview.side &&
      current.action === preview.action &&
      current.title === preview.title)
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

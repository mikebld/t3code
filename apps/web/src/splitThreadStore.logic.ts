import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts";

export type SplitSide = "left" | "right";

export interface SplitPair {
  readonly left: ScopedThreadRef;
  readonly right: ScopedThreadRef;
}

export interface SplitThreadState {
  readonly threadRef: ScopedThreadRef;
  readonly side: SplitSide;
}

export type SplitDropAction =
  | { readonly kind: "noop" }
  | { readonly kind: "open"; readonly threadRef: ScopedThreadRef; readonly side: SplitSide }
  | { readonly kind: "replace-primary"; readonly threadRef: ScopedThreadRef }
  | { readonly kind: "swap" };

export type SplitAltClickAction =
  | { readonly kind: "noop" }
  | { readonly kind: "navigate"; readonly threadRef: ScopedThreadRef }
  | { readonly kind: "open"; readonly threadRef: ScopedThreadRef; readonly side: SplitSide }
  | { readonly kind: "close" };

export type SplitThreadTargetAction =
  | { readonly kind: "noop" }
  | {
      readonly kind: "pair";
      readonly left: ScopedThreadRef;
      readonly right: ScopedThreadRef;
      readonly navigateTo: ScopedThreadRef | null;
    };

export type SplitShortcutAction = "close" | "swap" | "focus-left" | "focus-right";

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

  if (!event.altKey && (event.code === "Backslash" || event.key === "\\" || event.key === "|")) {
    return event.shiftKey ? "swap" : "close";
  }

  if (event.altKey && !event.shiftKey) {
    if (event.key === "ArrowLeft") return "focus-left";
    if (event.key === "ArrowRight") return "focus-right";
  }

  return null;
}

export const DEFAULT_SPLIT_RATIO = 0.5;
export const MIN_SPLIT_RATIO = 0.25;
export const MAX_SPLIT_RATIO = 0.75;

export function clampSplitRatio(ratio: number): number {
  if (!Number.isFinite(ratio)) return DEFAULT_SPLIT_RATIO;
  return Math.min(MAX_SPLIT_RATIO, Math.max(MIN_SPLIT_RATIO, ratio));
}

export function resolveSplitDropSide(
  point: { readonly x: number; readonly y: number },
  rect: {
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
  },
): SplitSide | null {
  if (rect.width <= 0 || rect.height <= 0) return null;
  if (
    point.x < rect.left ||
    point.x > rect.left + rect.width ||
    point.y < rect.top ||
    point.y > rect.top + rect.height
  ) {
    return null;
  }
  return point.x < rect.left + rect.width / 2 ? "left" : "right";
}

function sameThread(a: ScopedThreadRef | null, b: ScopedThreadRef | null): boolean {
  return a !== null && b !== null && scopedThreadKey(a) === scopedThreadKey(b);
}

export function splitPairKey(pair: SplitPair): string {
  return `${scopedThreadKey(pair.left)}|${scopedThreadKey(pair.right)}`;
}

export function pairContainsThread(pair: SplitPair, threadRef: ScopedThreadRef): boolean {
  return sameThread(pair.left, threadRef) || sameThread(pair.right, threadRef);
}

export function findSplitPairForThread(
  pairs: readonly SplitPair[],
  threadRef: ScopedThreadRef | null,
): SplitPair | null {
  if (threadRef === null) return null;
  return pairs.find((pair) => pairContainsThread(pair, threadRef)) ?? null;
}

/**
 * Given the active primary route thread, returns the secondary pane and which side it sits on
 * so `[pair.left | pair.right]` always renders in the exact saved left/right order.
 */
export function resolveActiveSplitForPrimary(
  pairs: readonly SplitPair[],
  primaryRef: ScopedThreadRef | null,
): SplitThreadState | null {
  const pair = findSplitPairForThread(pairs, primaryRef);
  if (pair === null || primaryRef === null) return null;
  if (sameThread(pair.left, primaryRef)) {
    return { threadRef: pair.right, side: "right" };
  }
  return { threadRef: pair.left, side: "left" };
}

/**
 * Pairs `primaryRef` with `otherRef` placing `otherRef` on `otherSide`.
 * Each thread belongs to at most one pair, so any prior pairs containing either thread are dissolved.
 */
export function upsertSplitPair(
  pairs: readonly SplitPair[],
  primaryRef: ScopedThreadRef,
  otherRef: ScopedThreadRef,
  otherSide: SplitSide,
): readonly SplitPair[] {
  if (sameThread(primaryRef, otherRef)) return pairs;
  const nextPair: SplitPair =
    otherSide === "left"
      ? { left: otherRef, right: primaryRef }
      : { left: primaryRef, right: otherRef };
  const remaining = pairs.filter(
    (pair) => !pairContainsThread(pair, primaryRef) && !pairContainsThread(pair, otherRef),
  );
  return [nextPair, ...remaining];
}

/** Replaces `primaryRef` with `nextPrimaryRef` inside its current pair, keeping the partner on the same side. */
export function replacePrimaryInSplitPairs(
  pairs: readonly SplitPair[],
  primaryRef: ScopedThreadRef,
  nextPrimaryRef: ScopedThreadRef,
): readonly SplitPair[] {
  const existing = findSplitPairForThread(pairs, primaryRef);
  if (existing === null || sameThread(primaryRef, nextPrimaryRef)) return pairs;
  const partnerRef = sameThread(existing.left, primaryRef) ? existing.right : existing.left;
  const partnerSide: SplitSide = sameThread(existing.left, primaryRef) ? "right" : "left";
  if (sameThread(partnerRef, nextPrimaryRef)) return pairs;
  return upsertSplitPair(pairs, nextPrimaryRef, partnerRef, partnerSide);
}

export function swapSplitPairForThread(
  pairs: readonly SplitPair[],
  threadRef: ScopedThreadRef,
): readonly SplitPair[] {
  return pairs.map((pair) =>
    pairContainsThread(pair, threadRef) ? { left: pair.right, right: pair.left } : pair,
  );
}

export function removeSplitPairForThread(
  pairs: readonly SplitPair[],
  threadRef: ScopedThreadRef,
): readonly SplitPair[] {
  return pairs.filter((pair) => !pairContainsThread(pair, threadRef));
}

export interface PartitionedSidebarSplitPairs {
  readonly topLevelPairs: readonly SplitPair[];
  readonly pairsByFolderKey: ReadonlyMap<string, readonly SplitPair[]>;
  readonly groupedThreadKeysByFolderKey: ReadonlyMap<string, ReadonlySet<string>>;
}

/**
 * Places a split pair inside its project folder when both threads live in the same folder,
 * and keeps cross-project (or flat-list) pairs in the top-level Split block.
 */
export function partitionSidebarSplitPairs(
  pairs: readonly SplitPair[],
  folderKeyByThreadKey: ReadonlyMap<string, string>,
): PartitionedSidebarSplitPairs {
  const topLevelPairs: SplitPair[] = [];
  const pairsByFolderKey = new Map<string, SplitPair[]>();
  const groupedThreadKeysByFolderKey = new Map<string, Set<string>>();

  for (const pair of pairs) {
    const leftKey = scopedThreadKey(pair.left);
    const rightKey = scopedThreadKey(pair.right);
    const leftFolder = folderKeyByThreadKey.get(leftKey);
    const rightFolder = folderKeyByThreadKey.get(rightKey);

    if (leftFolder !== undefined && leftFolder === rightFolder) {
      const folderPairs = pairsByFolderKey.get(leftFolder);
      if (folderPairs) folderPairs.push(pair);
      else pairsByFolderKey.set(leftFolder, [pair]);

      const groupedKeys = groupedThreadKeysByFolderKey.get(leftFolder) ?? new Set<string>();
      groupedKeys.add(leftKey);
      groupedKeys.add(rightKey);
      groupedThreadKeysByFolderKey.set(leftFolder, groupedKeys);
    } else {
      topLevelPairs.push(pair);
    }
  }

  return {
    topLevelPairs,
    pairsByFolderKey,
    groupedThreadKeysByFolderKey,
  };
}

export function resolveSplitActionOnDrop(input: {
  readonly draggedRef: ScopedThreadRef;
  readonly dropSide: SplitSide;
  readonly primaryRef: ScopedThreadRef | null;
  readonly currentSplit: SplitThreadState | null;
}): SplitDropAction {
  const { draggedRef, dropSide, primaryRef, currentSplit } = input;
  if (primaryRef === null) return { kind: "noop" };
  if (currentSplit === null) {
    if (sameThread(draggedRef, primaryRef)) return { kind: "noop" };
    return { kind: "open", threadRef: draggedRef, side: dropSide };
  }

  if (dropSide === currentSplit.side) {
    if (sameThread(draggedRef, currentSplit.threadRef)) return { kind: "noop" };
    if (sameThread(draggedRef, primaryRef)) return { kind: "swap" };
    return { kind: "open", threadRef: draggedRef, side: dropSide };
  }

  if (sameThread(draggedRef, primaryRef)) return { kind: "noop" };
  if (sameThread(draggedRef, currentSplit.threadRef)) return { kind: "swap" };
  return { kind: "replace-primary", threadRef: draggedRef };
}

export function resolveSplitActionOnAltClick(input: {
  readonly clickedRef: ScopedThreadRef;
  readonly primaryRef: ScopedThreadRef | null;
  readonly currentSplit: SplitThreadState | null;
}): SplitAltClickAction {
  const { clickedRef, primaryRef, currentSplit } = input;
  if (primaryRef === null) {
    return { kind: "navigate", threadRef: clickedRef };
  }
  if (sameThread(clickedRef, primaryRef)) {
    return { kind: "noop" };
  }
  if (currentSplit !== null && sameThread(clickedRef, currentSplit.threadRef)) {
    return { kind: "close" };
  }
  return {
    kind: "open",
    threadRef: clickedRef,
    side: currentSplit?.side ?? "right",
  };
}

export function resolveThreadOnThreadSplitDrop(input: {
  readonly draggedRef: ScopedThreadRef;
  readonly targetRef: ScopedThreadRef;
  readonly primaryRef: ScopedThreadRef | null;
  readonly pairs: readonly SplitPair[];
}): SplitThreadTargetAction {
  const { draggedRef, targetRef, primaryRef, pairs } = input;
  if (sameThread(draggedRef, targetRef)) return { kind: "noop" };

  const existingPair = findSplitPairForThread(pairs, targetRef);
  if (existingPair !== null && pairContainsThread(existingPair, draggedRef)) {
    const alreadyViewing =
      sameThread(primaryRef, existingPair.left) || sameThread(primaryRef, existingPair.right);
    if (alreadyViewing) return { kind: "noop" };
    return {
      kind: "pair",
      left: existingPair.left,
      right: existingPair.right,
      navigateTo: targetRef,
    };
  }

  if (sameThread(draggedRef, primaryRef)) {
    return { kind: "pair", left: draggedRef, right: targetRef, navigateTo: null };
  }
  if (sameThread(targetRef, primaryRef)) {
    return { kind: "pair", left: targetRef, right: draggedRef, navigateTo: null };
  }
  return { kind: "pair", left: targetRef, right: draggedRef, navigateTo: targetRef };
}

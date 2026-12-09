import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  clampSplitRatio,
  partitionSidebarSplitPairs,
  removeSplitPairForThread,
  replacePrimaryInSplitPairs,
  resolveActiveSplitForPrimary,
  resolveSplitActionOnAltClick,
  resolveSplitActionOnDrop,
  resolveSplitDropSide,
  resolveSplitShortcut,
  resolveThreadOnThreadSplitDrop,
  swapSplitPairForThread,
  upsertSplitPair,
  type SplitPair,
  type SplitThreadState,
} from "./splitThreadStore.logic";

const ENV_A = EnvironmentId.make("env-a");
const THREAD_A = scopeThreadRef(ENV_A, ThreadId.make("thread-a"));
const THREAD_B = scopeThreadRef(ENV_A, ThreadId.make("thread-b"));
const THREAD_C = scopeThreadRef(ENV_A, ThreadId.make("thread-c"));
const THREAD_D = scopeThreadRef(ENV_A, ThreadId.make("thread-d"));

describe("splitThreadStore.logic", () => {
  it("clamps split ratio within [0.25, 0.75] and falls back to 0.5", () => {
    expect(clampSplitRatio(0.5)).toBe(0.5);
    expect(clampSplitRatio(0.1)).toBe(0.25);
    expect(clampSplitRatio(0.95)).toBe(0.75);
    expect(clampSplitRatio(Number.NaN)).toBe(0.5);
    expect(clampSplitRatio(Number.POSITIVE_INFINITY)).toBe(0.5);
  });

  it("resolves drop side relative to the workspace rect", () => {
    const rect = { left: 260, top: 0, width: 1000, height: 800 };
    expect(resolveSplitDropSide({ x: 259, y: 400 }, rect)).toBeNull();
    expect(resolveSplitDropSide({ x: 1261, y: 400 }, rect)).toBeNull();
    expect(resolveSplitDropSide({ x: 300, y: 400 }, rect)).toBe("left");
    expect(resolveSplitDropSide({ x: 759, y: 400 }, rect)).toBe("left");
    expect(resolveSplitDropSide({ x: 760, y: 400 }, rect)).toBe("right");
    expect(resolveSplitDropSide({ x: 1200, y: 400 }, rect)).toBe("right");
  });

  it("persists split pairs and restores exact left/right order when returning to either thread", () => {
    const pairs = upsertSplitPair([], THREAD_A, THREAD_B, "right");
    expect(pairs).toEqual([{ left: THREAD_A, right: THREAD_B }]);

    // Switching away to C exits split view while keeping (A, B) saved.
    expect(resolveActiveSplitForPrimary(pairs, THREAD_C)).toBeNull();

    // Returning to A puts B on the right.
    expect(resolveActiveSplitForPrimary(pairs, THREAD_A)).toEqual({
      threadRef: THREAD_B,
      side: "right",
    });

    // Returning to B keeps A on the left (same visual order).
    expect(resolveActiveSplitForPrimary(pairs, THREAD_B)).toEqual({
      threadRef: THREAD_A,
      side: "left",
    });
  });

  it("keeps multiple independent pairs and ensures each thread belongs to at most one pair", () => {
    let pairs: readonly SplitPair[] = upsertSplitPair([], THREAD_A, THREAD_B, "right");
    pairs = upsertSplitPair(pairs, THREAD_C, THREAD_D, "left");
    expect(pairs).toEqual([
      { left: THREAD_D, right: THREAD_C },
      { left: THREAD_A, right: THREAD_B },
    ]);

    // Pairing A with D dissolves both old pairs and creates (A, D).
    pairs = upsertSplitPair(pairs, THREAD_A, THREAD_D, "right");
    expect(pairs).toEqual([{ left: THREAD_A, right: THREAD_D }]);
  });

  it("replaces primary side, swaps sides, and unpairs cleanly", () => {
    let pairs: readonly SplitPair[] = upsertSplitPair([], THREAD_A, THREAD_B, "right");
    pairs = replacePrimaryInSplitPairs(pairs, THREAD_A, THREAD_C);
    expect(pairs).toEqual([{ left: THREAD_C, right: THREAD_B }]);

    pairs = swapSplitPairForThread(pairs, THREAD_C);
    expect(pairs).toEqual([{ left: THREAD_B, right: THREAD_C }]);

    pairs = removeSplitPairForThread(pairs, THREAD_B);
    expect(pairs).toEqual([]);
  });

  it("opens split on dropped side when currently single-pane", () => {
    expect(
      resolveSplitActionOnDrop({
        draggedRef: THREAD_B,
        dropSide: "right",
        primaryRef: THREAD_A,
        currentSplit: null,
      }),
    ).toEqual({ kind: "open", threadRef: THREAD_B, side: "right" });

    expect(
      resolveSplitActionOnDrop({
        draggedRef: THREAD_B,
        dropSide: "left",
        primaryRef: THREAD_A,
        currentSplit: null,
      }),
    ).toEqual({ kind: "open", threadRef: THREAD_B, side: "left" });
  });

  it("replaces either pane or swaps when already in split mode", () => {
    const currentSplit: SplitThreadState = { threadRef: THREAD_B, side: "right" };

    expect(
      resolveSplitActionOnDrop({
        draggedRef: THREAD_C,
        dropSide: "right",
        primaryRef: THREAD_A,
        currentSplit,
      }),
    ).toEqual({ kind: "open", threadRef: THREAD_C, side: "right" });

    expect(
      resolveSplitActionOnDrop({
        draggedRef: THREAD_C,
        dropSide: "left",
        primaryRef: THREAD_A,
        currentSplit,
      }),
    ).toEqual({ kind: "replace-primary", threadRef: THREAD_C });

    expect(
      resolveSplitActionOnDrop({
        draggedRef: THREAD_A,
        dropSide: "right",
        primaryRef: THREAD_A,
        currentSplit,
      }),
    ).toEqual({ kind: "swap" });

    expect(
      resolveSplitActionOnDrop({
        draggedRef: THREAD_B,
        dropSide: "left",
        primaryRef: THREAD_A,
        currentSplit,
      }),
    ).toEqual({ kind: "swap" });
  });

  it("handles Alt+Click to open, replace, toggle-close, or fall back to navigate", () => {
    expect(
      resolveSplitActionOnAltClick({
        clickedRef: THREAD_B,
        primaryRef: THREAD_A,
        currentSplit: null,
      }),
    ).toEqual({ kind: "open", threadRef: THREAD_B, side: "right" });

    expect(
      resolveSplitActionOnAltClick({
        clickedRef: THREAD_B,
        primaryRef: THREAD_A,
        currentSplit: { threadRef: THREAD_B, side: "left" },
      }),
    ).toEqual({ kind: "close" });

    expect(
      resolveSplitActionOnAltClick({
        clickedRef: THREAD_C,
        primaryRef: THREAD_A,
        currentSplit: { threadRef: THREAD_B, side: "left" },
      }),
    ).toEqual({ kind: "open", threadRef: THREAD_C, side: "left" });

    expect(
      resolveSplitActionOnAltClick({
        clickedRef: THREAD_B,
        primaryRef: null,
        currentSplit: null,
      }),
    ).toEqual({ kind: "navigate", threadRef: THREAD_B });
  });

  it("partitions same-project pairs under their folder and cross-project pairs at top level", () => {
    const pairs: readonly SplitPair[] = [
      { left: THREAD_A, right: THREAD_B },
      { left: THREAD_C, right: THREAD_D },
    ];
    const folderKeyByThreadKey = new Map<string, string>([
      [`${ENV_A}:${THREAD_A.threadId}`, "proj:yg"],
      [`${ENV_A}:${THREAD_B.threadId}`, "proj:yg"],
      [`${ENV_A}:${THREAD_C.threadId}`, "proj:yg"],
      [`${ENV_A}:${THREAD_D.threadId}`, "proj:grayn"],
    ]);

    const partitioned = partitionSidebarSplitPairs(pairs, folderKeyByThreadKey);
    expect(partitioned.pairsByFolderKey.get("proj:yg")).toEqual([
      { left: THREAD_A, right: THREAD_B },
    ]);
    expect(partitioned.topLevelPairs).toEqual([{ left: THREAD_C, right: THREAD_D }]);
    expect(partitioned.groupedThreadKeysByFolderKey.get("proj:yg")).toEqual(
      new Set([`${ENV_A}:${THREAD_A.threadId}`, `${ENV_A}:${THREAD_B.threadId}`]),
    );
  });

  it("resolves split-view keyboard shortcuts on macOS and non-macOS", () => {
    const base = {
      code: "Backslash",
      key: "\\",
      metaKey: false,
      ctrlKey: false,
      altKey: false,
      shiftKey: false,
    };
    expect(resolveSplitShortcut({ ...base, metaKey: true }, true)).toBe("close");
    expect(resolveSplitShortcut({ ...base, metaKey: true, shiftKey: true }, true)).toBe("swap");
    expect(resolveSplitShortcut({ ...base, ctrlKey: true }, true)).toBeNull();
    expect(resolveSplitShortcut({ ...base, ctrlKey: true }, false)).toBe("close");
    expect(resolveSplitShortcut({ ...base, ctrlKey: true, shiftKey: true }, false)).toBe("swap");
    expect(
      resolveSplitShortcut(
        { ...base, code: "ArrowLeft", key: "ArrowLeft", metaKey: true, altKey: true },
        true,
      ),
    ).toBe("focus-left");
    expect(
      resolveSplitShortcut(
        { ...base, code: "ArrowRight", key: "ArrowRight", ctrlKey: true, altKey: true },
        false,
      ),
    ).toBe("focus-right");
    expect(
      resolveSplitShortcut({ ...base, code: "ArrowLeft", key: "ArrowLeft", altKey: true }, true),
    ).toBeNull();
  });

  it("resolves dragging a thread directly onto another thread in the sidebar", () => {
    expect(
      resolveThreadOnThreadSplitDrop({
        draggedRef: THREAD_A,
        targetRef: THREAD_A,
        primaryRef: THREAD_A,
        pairs: [],
      }),
    ).toEqual({ kind: "noop" });

    expect(
      resolveThreadOnThreadSplitDrop({
        draggedRef: THREAD_A,
        targetRef: THREAD_B,
        primaryRef: THREAD_C,
        pairs: [],
      }),
    ).toEqual({ kind: "pair", left: THREAD_B, right: THREAD_A, navigateTo: THREAD_B });

    expect(
      resolveThreadOnThreadSplitDrop({
        draggedRef: THREAD_A,
        targetRef: THREAD_B,
        primaryRef: THREAD_A,
        pairs: [],
      }),
    ).toEqual({ kind: "pair", left: THREAD_A, right: THREAD_B, navigateTo: null });

    expect(
      resolveThreadOnThreadSplitDrop({
        draggedRef: THREAD_A,
        targetRef: THREAD_B,
        primaryRef: THREAD_B,
        pairs: [],
      }),
    ).toEqual({ kind: "pair", left: THREAD_B, right: THREAD_A, navigateTo: null });

    const existingPairs: readonly SplitPair[] = [{ left: THREAD_A, right: THREAD_B }];
    expect(
      resolveThreadOnThreadSplitDrop({
        draggedRef: THREAD_A,
        targetRef: THREAD_B,
        primaryRef: THREAD_B,
        pairs: existingPairs,
      }),
    ).toEqual({ kind: "noop" });
    expect(
      resolveThreadOnThreadSplitDrop({
        draggedRef: THREAD_A,
        targetRef: THREAD_B,
        primaryRef: THREAD_C,
        pairs: existingPairs,
      }),
    ).toEqual({ kind: "pair", left: THREAD_A, right: THREAD_B, navigateTo: THREAD_B });
  });
});

import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it } from "vite-plus/test";

import {
  dissolveSplitGroupForThread,
  equalSplitRatios,
  insertThreadIntoSplitGroups,
  movePaneInSplitGroup,
  normalizeSplitRatios,
  partitionSidebarSplitGroups,
  removeThreadFromSplitGroups,
  replacePaneInSplitGroups,
  resizeSplitDivider,
  resolveActiveSplitGroup,
  resolveSplitActionOnAltClick,
  resolveSplitShortcut,
  resolveThreadOnThreadSplitDrop,
  resolveWorkspaceSplitDropAction,
  rotateSplitGroupForThread,
  type SplitGroup,
} from "./splitThreadStore.logic";

const ENV_A = EnvironmentId.make("env-a");
const THREAD_A = scopeThreadRef(ENV_A, ThreadId.make("thread-a"));
const THREAD_B = scopeThreadRef(ENV_A, ThreadId.make("thread-b"));
const THREAD_C = scopeThreadRef(ENV_A, ThreadId.make("thread-c"));
const THREAD_D = scopeThreadRef(ENV_A, ThreadId.make("thread-d"));

describe("splitThreadStore.logic", () => {
  it("normalizes ratios and resizes adjacent panes while holding non-adjacent panes fixed", () => {
    expect(equalSplitRatios(2)).toEqual([0.5, 0.5]);
    expect(normalizeSplitRatios([0.05, 0.95], 2)[0]).toBeGreaterThanOrEqual(0.17);

    const thirds = equalSplitRatios(3);
    const resizedFirst = resizeSplitDivider(thirds, 0, 0.5);
    expect(resizedFirst[0]).toBeCloseTo(0.4667, 3);
    expect(resizedFirst[1]).toBeCloseTo(0.2, 3);
    expect(resizedFirst[2]).toBeCloseTo(1 / 3, 4);

    const resizedSecond = resizeSplitDivider(thirds, 1, 0.75);
    expect(resizedSecond[0]).toBeCloseTo(1 / 3, 4);
    expect(resizedSecond[1]).toBeCloseTo(0.4167, 3);
    expect(resizedSecond[2]).toBeCloseTo(0.25, 3);
  });

  it("grows a 2-pane split into a 3-pane split, removes one pane back to 2, and dissolves cleanly", () => {
    let groups: readonly SplitGroup[] = insertThreadIntoSplitGroups([], THREAD_A, THREAD_B, 1);
    expect(groups).toHaveLength(1);
    expect(groups[0]!.threads).toEqual([THREAD_A, THREAD_B]);

    // Insert 3rd thread in the middle -> [A, C, B]
    groups = insertThreadIntoSplitGroups(groups, THREAD_A, THREAD_C, 1);
    expect(groups[0]!.threads).toEqual([THREAD_A, THREAD_C, THREAD_B]);
    expect(groups[0]!.ratios).toHaveLength(3);

    // Returning to any of A, B, or C restores the full 3-pane group.
    expect(resolveActiveSplitGroup(groups, THREAD_B)?.primaryIndex).toBe(2);
    expect(resolveActiveSplitGroup(groups, THREAD_D)).toBeNull();

    // Removing 1 pane drops cleanly back to 2 panes with [0.5, 0.5].
    groups = removeThreadFromSplitGroups(groups, THREAD_C);
    expect(groups[0]!.threads).toEqual([THREAD_A, THREAD_B]);
    expect(groups[0]!.ratios).toEqual([0.5, 0.5]);

    // Removing another pane dissolves the 2-pane group.
    groups = removeThreadFromSplitGroups(groups, THREAD_B);
    expect(groups).toEqual([]);
  });

  it("replaces, reorders, rotates, and dissolves split groups", () => {
    let groups: readonly SplitGroup[] = insertThreadIntoSplitGroups([], THREAD_A, THREAD_B, 1);
    groups = insertThreadIntoSplitGroups(groups, THREAD_A, THREAD_C, 2);
    expect(groups[0]!.threads).toEqual([THREAD_A, THREAD_B, THREAD_C]);

    // Reorder C to index 0 -> [C, A, B]
    groups = movePaneInSplitGroup(groups, THREAD_C, 0);
    expect(groups[0]!.threads).toEqual([THREAD_C, THREAD_A, THREAD_B]);

    // Rotate -> [A, B, C]
    groups = rotateSplitGroupForThread(groups, THREAD_A);
    expect(groups[0]!.threads).toEqual([THREAD_A, THREAD_B, THREAD_C]);

    // Replace B with D -> [A, D, C]
    groups = replacePaneInSplitGroups(groups, THREAD_B, THREAD_D);
    expect(groups[0]!.threads).toEqual([THREAD_A, THREAD_D, THREAD_C]);

    // Dissolve removes entire group.
    expect(dissolveSplitGroupForThread(groups, THREAD_D)).toEqual([]);
  });

  it("resolves workspace drop zones for 1-pane, 2-pane (insert left/middle/right), and 3-pane (replace/move)", () => {
    const rect = { left: 0, top: 0, width: 900, height: 600 };

    // Single pane: left or right insert.
    expect(
      resolveWorkspaceSplitDropAction({
        point: { x: 100, y: 300 },
        rect,
        draggedRef: THREAD_B,
        primaryRef: THREAD_A,
        activeGroup: null,
      }),
    ).toEqual({ kind: "insert", threadRef: THREAD_B, insertIndex: 0 });

    // 2-pane: dragging a 3rd thread inserts left (0), middle (1), or right (2).
    const twoPane: SplitGroup = { threads: [THREAD_A, THREAD_B], ratios: [0.5, 0.5] };
    expect(
      resolveWorkspaceSplitDropAction({
        point: { x: 150, y: 300 },
        rect,
        draggedRef: THREAD_C,
        primaryRef: THREAD_A,
        activeGroup: twoPane,
      }),
    ).toEqual({ kind: "insert", threadRef: THREAD_C, insertIndex: 0 });
    expect(
      resolveWorkspaceSplitDropAction({
        point: { x: 450, y: 300 },
        rect,
        draggedRef: THREAD_C,
        primaryRef: THREAD_A,
        activeGroup: twoPane,
      }),
    ).toEqual({ kind: "insert", threadRef: THREAD_C, insertIndex: 1 });
    expect(
      resolveWorkspaceSplitDropAction({
        point: { x: 750, y: 300 },
        rect,
        draggedRef: THREAD_C,
        primaryRef: THREAD_A,
        activeGroup: twoPane,
      }),
    ).toEqual({ kind: "insert", threadRef: THREAD_C, insertIndex: 2 });

    // 3-pane (full): dragging a 4th thread replaces the hovered pane; dragging an existing pane moves it.
    const threePane: SplitGroup = {
      threads: [THREAD_A, THREAD_B, THREAD_C],
      ratios: equalSplitRatios(3),
    };
    expect(
      resolveWorkspaceSplitDropAction({
        point: { x: 450, y: 300 },
        rect,
        draggedRef: THREAD_D,
        primaryRef: THREAD_A,
        activeGroup: threePane,
      }),
    ).toEqual({ kind: "replace", threadRef: THREAD_D, targetIndex: 1 });
    expect(
      resolveWorkspaceSplitDropAction({
        point: { x: 750, y: 300 },
        rect,
        draggedRef: THREAD_A,
        primaryRef: THREAD_A,
        activeGroup: threePane,
      }),
    ).toEqual({ kind: "move", threadRef: THREAD_A, toIndex: 2 });
  });

  it("handles Alt+Click to add a 2nd/3rd pane or toggle-remove an open pane", () => {
    const twoPane: SplitGroup = { threads: [THREAD_A, THREAD_B], ratios: [0.5, 0.5] };
    expect(
      resolveSplitActionOnAltClick({
        clickedRef: THREAD_C,
        primaryRef: THREAD_A,
        activeGroup: twoPane,
      }),
    ).toEqual({ kind: "insert", threadRef: THREAD_C });

    expect(
      resolveSplitActionOnAltClick({
        clickedRef: THREAD_B,
        primaryRef: THREAD_A,
        activeGroup: twoPane,
      }),
    ).toEqual({ kind: "remove", threadRef: THREAD_B });

    expect(
      resolveSplitActionOnAltClick({
        clickedRef: THREAD_B,
        primaryRef: null,
        activeGroup: null,
      }),
    ).toEqual({ kind: "navigate", threadRef: THREAD_B });
  });

  it("partitions same-project 2-pane and 3-pane groups under their folder", () => {
    const groups: readonly SplitGroup[] = [
      { threads: [THREAD_A, THREAD_B, THREAD_C], ratios: equalSplitRatios(3) },
      { threads: [THREAD_A, THREAD_D], ratios: [0.5, 0.5] },
    ];
    const folderKeyByThreadKey = new Map<string, string>([
      [`${ENV_A}:${THREAD_A.threadId}`, "proj:yg"],
      [`${ENV_A}:${THREAD_B.threadId}`, "proj:yg"],
      [`${ENV_A}:${THREAD_C.threadId}`, "proj:yg"],
      [`${ENV_A}:${THREAD_D.threadId}`, "proj:grayn"],
    ]);

    const partitioned = partitionSidebarSplitGroups(groups, folderKeyByThreadKey);
    expect(partitioned.groupsByFolderKey.get("proj:yg")).toEqual([groups[0]]);
    expect(partitioned.topLevelGroups).toEqual([groups[1]]);
    expect(partitioned.groupedThreadKeysByFolderKey.get("proj:yg")?.size).toBe(3);
  });

  it("resolves thread-on-thread drops to pair, expand to 3 panes, replace at 3, or reorder inside a split card", () => {
    const twoPane: readonly SplitGroup[] = [{ threads: [THREAD_A, THREAD_B], ratios: [0.5, 0.5] }];

    // Dropping C onto A in a 2-pane group expands to 3 panes.
    expect(
      resolveThreadOnThreadSplitDrop({
        draggedRef: THREAD_C,
        targetRef: THREAD_A,
        primaryRef: THREAD_A,
        groups: twoPane,
      }),
    ).toEqual({
      kind: "insert",
      anchorRef: THREAD_A,
      incomingRef: THREAD_C,
      insertIndex: 2,
      navigateTo: null,
    });

    // Reordering inside the same Split card moves the pane.
    expect(
      resolveThreadOnThreadSplitDrop({
        draggedRef: THREAD_A,
        targetRef: THREAD_B,
        primaryRef: THREAD_A,
        groups: twoPane,
        reorderWithinSameGroup: true,
      }),
    ).toEqual({ kind: "move", threadRef: THREAD_A, toIndex: 1 });

    // Dropping D onto B in a full 3-pane group replaces B.
    const threePane: readonly SplitGroup[] = [
      { threads: [THREAD_A, THREAD_B, THREAD_C], ratios: equalSplitRatios(3) },
    ];
    expect(
      resolveThreadOnThreadSplitDrop({
        draggedRef: THREAD_D,
        targetRef: THREAD_B,
        primaryRef: THREAD_A,
        groups: threePane,
      }),
    ).toEqual({
      kind: "replace",
      targetRef: THREAD_B,
      replacementRef: THREAD_D,
      navigateTo: null,
    });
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
    expect(resolveSplitShortcut({ ...base, metaKey: true }, true)).toBe("close-active");
    expect(resolveSplitShortcut({ ...base, metaKey: true, shiftKey: true }, true)).toBe("rotate");
    // Option turns the key into "«" on a Mac, so only the code still names it.
    expect(resolveSplitShortcut({ ...base, key: "«", metaKey: true, altKey: true }, true)).toBe(
      "broadcast",
    );
    // AltGr reports Ctrl+Alt, and types a backslash on German Windows keyboards.
    expect(
      resolveSplitShortcut(
        { ...base, code: "Minus", key: "\\", ctrlKey: true, altKey: true },
        false,
      ),
    ).toBeNull();
    expect(resolveSplitShortcut({ ...base, ctrlKey: true }, false)).toBe("close-active");
    expect(
      resolveSplitShortcut(
        { ...base, code: "ArrowLeft", key: "ArrowLeft", metaKey: true, altKey: true },
        true,
      ),
    ).toBe("focus-prev");
    expect(
      resolveSplitShortcut(
        { ...base, code: "ArrowRight", key: "ArrowRight", ctrlKey: true, altKey: true },
        false,
      ),
    ).toBe("focus-next");
  });
});

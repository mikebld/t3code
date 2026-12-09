import type { EnvironmentId, ScopedThreadRef } from "@t3tools/contracts";
import { type RefObject, useEffect, useEffectEvent, useSyncExternalStore } from "react";

import {
  clearSplitDragPreview,
  getSplitThreadSnapshot,
  getSplitWorkspaceHandler,
  pairSplitThreads,
  replacePrimaryInSplit,
  setSplitDragPreview,
  swapSplitPair,
  type SplitDragPreview,
} from "../../splitThreadStore";
import {
  resolveActiveSplitForPrimary,
  resolveSplitActionOnDrop,
  resolveSplitDropSide,
  type SplitDropAction,
  type SplitSide,
} from "../../splitThreadStore.logic";
import type { ThreadContextDropRef } from "./threadContextDrop.logic";

export const THREAD_CONTEXT_DROP_EVENT = "t3-thread-context-drop";
export const SPLIT_WORKSPACE_ATTRIBUTE = "data-split-workspace";

export function useThreadContextDrop(
  targetRef: RefObject<EventTarget | null>,
  environmentId: EnvironmentId,
  targetKey: string,
  onDrop: (refs: ReadonlyArray<ThreadContextDropRef>, isActive: () => boolean) => void,
) {
  const handleDrop = useEffectEvent(onDrop);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes the target element to thread-context drop events and marks old drops inactive
  useEffect(() => {
    const target = targetRef.current;
    if (!target) return;
    let active = true;
    const listener = (event: Event) =>
      handleDrop((event as CustomEvent<ReadonlyArray<ThreadContextDropRef>>).detail, () => active);
    target.addEventListener(THREAD_CONTEXT_DROP_EVENT, listener);
    return () => {
      active = false;
      target.removeEventListener(THREAD_CONTEXT_DROP_EVENT, listener);
    };
  }, [
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- A new environment or target ends the previous listener, so isActive reports false to drops still in flight for it.
    environmentId,
    targetKey,
    targetRef,
  ]);
}

const DROP_TARGET_ATTRIBUTE = "data-thread-context-drop";
const DROP_OVER_ATTRIBUTE = "data-thread-context-over";

export interface ThreadContextDragGhost {
  readonly x: number;
  readonly y: number;
  readonly title: string;
  readonly count: number;
  readonly splitPreview: Pick<SplitDragPreview, "side" | "action"> | null;
}

let ghost: ThreadContextDragGhost | null = null;
const listeners = new Set<() => void>();

function setGhost(next: ThreadContextDragGhost | null) {
  if (ghost === next) return;
  ghost = next;
  for (const listener of listeners) listener();
}

export function useThreadContextDragGhost(): ThreadContextDragGhost | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => ghost,
    () => null,
  );
}

let overTarget: HTMLElement | null = null;

function findDropTarget(point: { x: number; y: number }): HTMLElement | null {
  return (
    document
      .elementFromPoint(point.x, point.y)
      ?.closest<HTMLElement>(`[${DROP_TARGET_ATTRIBUTE}]`) ?? null
  );
}

function resolveWorkspaceSplitDrop(
  point: { x: number; y: number },
  singleThreadRef: ScopedThreadRef | null,
): {
  readonly side: SplitSide;
  readonly primaryRef: ScopedThreadRef;
  readonly action: SplitDropAction;
} | null {
  if (singleThreadRef === null) return null;
  const handler = getSplitWorkspaceHandler();
  if (handler === null) return null;
  const primaryRef = handler.getPrimaryRef();
  if (primaryRef === null) return null;
  const workspace = document.querySelector<HTMLElement>(`[${SPLIT_WORKSPACE_ATTRIBUTE}="true"]`);
  if (workspace === null) return null;
  const side = resolveSplitDropSide(point, workspace.getBoundingClientRect());
  if (side === null) return null;
  const currentSplit = resolveActiveSplitForPrimary(getSplitThreadSnapshot().pairs, primaryRef);
  const action = resolveSplitActionOnDrop({
    draggedRef: singleThreadRef,
    dropSide: side,
    primaryRef,
    currentSplit,
  });
  return { side, primaryRef, action };
}

export function moveThreadContextDrag(
  point: { x: number; y: number },
  label: { title: string; count: number },
  threads?: ReadonlyArray<ScopedThreadRef>,
) {
  const target = findDropTarget(point);
  if (target !== overTarget) {
    overTarget?.removeAttribute(DROP_OVER_ATTRIBUTE);
    target?.setAttribute(DROP_OVER_ATTRIBUTE, "true");
    overTarget = target;
  }

  let splitPreview: Pick<SplitDragPreview, "side" | "action"> | null = null;
  if (target === null && threads?.length === 1) {
    const resolved = resolveWorkspaceSplitDrop(point, threads[0] ?? null);
    if (resolved !== null && resolved.action.kind !== "noop") {
      splitPreview = { side: resolved.side, action: resolved.action.kind };
      setSplitDragPreview({
        side: resolved.side,
        action: resolved.action.kind,
        title: label.title,
      });
    } else {
      clearSplitDragPreview();
    }
  } else {
    clearSplitDragPreview();
  }

  setGhost({ x: point.x, y: point.y, ...label, splitPreview });
}

export function endThreadContextDrag() {
  overTarget?.removeAttribute(DROP_OVER_ATTRIBUTE);
  overTarget = null;
  clearSplitDragPreview();
  setGhost(null);
}

export function dropThreadContext(
  point: { x: number; y: number },
  threads: ReadonlyArray<ThreadContextDropRef>,
): boolean {
  clearSplitDragPreview();
  if (threads.length === 0) return false;
  const target = findDropTarget(point);
  if (target) {
    target.dispatchEvent(new CustomEvent(THREAD_CONTEXT_DROP_EVENT, { detail: threads }));
    return true;
  }
  if (threads.length !== 1) return false;
  const singleRef = threads[0]!;
  const resolved = resolveWorkspaceSplitDrop(point, {
    environmentId: singleRef.environmentId,
    threadId: singleRef.threadId,
  });
  if (resolved === null || resolved.action.kind === "noop") return false;
  switch (resolved.action.kind) {
    case "open":
      pairSplitThreads(resolved.primaryRef, resolved.action.threadRef, resolved.action.side);
      return true;
    case "replace-primary":
      replacePrimaryInSplit(resolved.primaryRef, resolved.action.threadRef);
      getSplitWorkspaceHandler()?.replacePrimary(resolved.action.threadRef);
      return true;
    case "swap":
      swapSplitPair(resolved.primaryRef);
      return true;
  }
}

export function threadContextDropTargetProps() {
  return { [DROP_TARGET_ATTRIBUTE]: "true" } as const;
}

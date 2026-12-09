import { parseScopedThreadKey, scopedThreadKey } from "@t3tools/client-runtime/environment";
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
  resolveThreadOnThreadSplitDrop,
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
const THREAD_ITEM_ATTRIBUTE = "data-thread-item";
const SPLIT_THREAD_OVER_ATTRIBUTE = "data-split-thread-over";

export type ThreadDragSplitPreview =
  | Pick<SplitDragPreview, "side" | "action">
  | { readonly action: "pair-thread" };

export interface ThreadContextDragGhost {
  readonly x: number;
  readonly y: number;
  readonly title: string;
  readonly count: number;
  readonly splitPreview: ThreadDragSplitPreview | null;
}

export interface SidebarThreadSplitHover {
  readonly targetKey: string;
  readonly draggedTitle: string;
}

let ghost: ThreadContextDragGhost | null = null;
const listeners = new Set<() => void>();

let threadSplitHover: SidebarThreadSplitHover | null = null;
const threadSplitHoverListeners = new Set<() => void>();

function setGhost(next: ThreadContextDragGhost | null) {
  if (ghost === next) return;
  ghost = next;
  for (const listener of listeners) listener();
}

function setThreadSplitHover(next: SidebarThreadSplitHover | null) {
  if (
    threadSplitHover?.targetKey === next?.targetKey &&
    threadSplitHover?.draggedTitle === next?.draggedTitle
  ) {
    return;
  }
  threadSplitHover = next;
  for (const listener of threadSplitHoverListeners) listener();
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

export function useSidebarThreadSplitHover(threadKey: string): string | null {
  return useSyncExternalStore(
    (listener) => {
      threadSplitHoverListeners.add(listener);
      return () => threadSplitHoverListeners.delete(listener);
    },
    () => (threadSplitHover?.targetKey === threadKey ? threadSplitHover.draggedTitle : null),
    () => null,
  );
}

let overTarget: HTMLElement | null = null;
let overThreadTarget: HTMLElement | null = null;

function setOverThreadTarget(next: HTMLElement | null) {
  if (next === overThreadTarget) return;
  overThreadTarget?.removeAttribute(SPLIT_THREAD_OVER_ATTRIBUTE);
  next?.setAttribute(SPLIT_THREAD_OVER_ATTRIBUTE, "true");
  overThreadTarget = next;
}

function findDropTarget(point: { x: number; y: number }): HTMLElement | null {
  return (
    document
      .elementFromPoint(point.x, point.y)
      ?.closest<HTMLElement>(`[${DROP_TARGET_ATTRIBUTE}]`) ?? null
  );
}

function findThreadSplitTarget(
  point: { x: number; y: number },
  draggedRef: ScopedThreadRef | null,
): { readonly element: HTMLElement; readonly threadRef: ScopedThreadRef } | null {
  if (draggedRef === null) return null;
  const element =
    document
      .elementFromPoint(point.x, point.y)
      ?.closest<HTMLElement>(`[${THREAD_ITEM_ATTRIBUTE}]`) ?? null;
  if (element === null) return null;
  const rawKey = element.getAttribute(THREAD_ITEM_ATTRIBUTE);
  if (!rawKey) return null;
  const targetRef = parseScopedThreadKey(rawKey);
  if (targetRef === null) return null;
  const action = resolveThreadOnThreadSplitDrop({
    draggedRef,
    targetRef,
    primaryRef: getSplitWorkspaceHandler()?.getPrimaryRef() ?? null,
    pairs: getSplitThreadSnapshot().pairs,
  });
  if (action.kind === "noop") return null;
  return { element, threadRef: targetRef };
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
  options?: { readonly allowThreadTarget?: boolean },
) {
  const target = findDropTarget(point);
  if (target !== overTarget) {
    overTarget?.removeAttribute(DROP_OVER_ATTRIBUTE);
    target?.setAttribute(DROP_OVER_ATTRIBUTE, "true");
    overTarget = target;
  }

  const singleThreadRef = threads?.length === 1 ? (threads[0] ?? null) : null;
  const threadTarget =
    target === null && options?.allowThreadTarget
      ? findThreadSplitTarget(point, singleThreadRef)
      : null;
  setOverThreadTarget(threadTarget?.element ?? null);
  setThreadSplitHover(
    threadTarget !== null
      ? { targetKey: scopedThreadKey(threadTarget.threadRef), draggedTitle: label.title }
      : null,
  );

  let splitPreview: ThreadDragSplitPreview | null = null;
  if (threadTarget !== null) {
    clearSplitDragPreview();
    splitPreview = { action: "pair-thread" };
  } else if (target === null && singleThreadRef !== null) {
    const resolved = resolveWorkspaceSplitDrop(point, singleThreadRef);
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
  setOverThreadTarget(null);
  setThreadSplitHover(null);
  clearSplitDragPreview();
  setGhost(null);
}

export function dropThreadContext(
  point: { x: number; y: number },
  threads: ReadonlyArray<ThreadContextDropRef>,
  options?: {
    readonly allowThreadTarget?: boolean;
    readonly onNavigate?: (threadRef: ScopedThreadRef) => void;
  },
): boolean {
  setOverThreadTarget(null);
  setThreadSplitHover(null);
  clearSplitDragPreview();
  if (threads.length === 0) return false;
  const target = findDropTarget(point);
  if (target) {
    target.dispatchEvent(new CustomEvent(THREAD_CONTEXT_DROP_EVENT, { detail: threads }));
    return true;
  }
  if (threads.length !== 1) return false;
  const singleRef = threads[0]!;
  const draggedRef: ScopedThreadRef = {
    environmentId: singleRef.environmentId,
    threadId: singleRef.threadId,
  };
  if (options?.allowThreadTarget) {
    const threadTarget = findThreadSplitTarget(point, draggedRef);
    if (threadTarget !== null) {
      const action = resolveThreadOnThreadSplitDrop({
        draggedRef,
        targetRef: threadTarget.threadRef,
        primaryRef: getSplitWorkspaceHandler()?.getPrimaryRef() ?? null,
        pairs: getSplitThreadSnapshot().pairs,
      });
      if (action.kind === "pair") {
        pairSplitThreads(action.left, action.right, "right");
        if (action.navigateTo !== null) {
          const navigate = options.onNavigate ?? getSplitWorkspaceHandler()?.replacePrimary;
          navigate?.(action.navigateTo);
        }
        return true;
      }
    }
  }
  const resolved = resolveWorkspaceSplitDrop(point, draggedRef);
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

import { parseScopedThreadKey, scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { type RefObject, useEffect, useEffectEvent, useSyncExternalStore } from "react";

import {
  clearSplitDragPreview,
  getSplitThreadSnapshot,
  getSplitWorkspaceHandler,
  insertSplitThread,
  moveSplitPane,
  previewFromWorkspaceDropAction,
  removeThreadFromSplit,
  replaceSplitPane,
  setSplitDragPreview,
} from "../../splitThreadStore";
import {
  findSplitGroupForThread,
  resolveActiveSplitGroup,
  resolveThreadOnThreadSplitDrop,
  resolveWorkspaceSplitDropAction,
  type WorkspaceSplitDropAction,
} from "../../splitThreadStore.logic";
import type { ThreadContextDropRef } from "./threadContextDrop.logic";

export const THREAD_CONTEXT_DROP_EVENT = "t3-thread-context-drop";
export const SPLIT_WORKSPACE_ATTRIBUTE = "data-split-workspace";
export const SPLIT_CARD_ATTRIBUTE = "data-sidebar-split-pair";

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
  | { readonly kind: "insert"; readonly insertIndex: number }
  | { readonly kind: "replace"; readonly targetIndex: number }
  | { readonly kind: "move"; readonly toIndex: number }
  | { readonly kind: "pair-thread" }
  | { readonly kind: "reorder-thread" }
  | { readonly kind: "detach-thread" };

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
  readonly mode: "pair" | "reorder";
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
    threadSplitHover?.draggedTitle === next?.draggedTitle &&
    threadSplitHover?.mode === next?.mode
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
    () =>
      threadSplitHover?.targetKey === threadKey && threadSplitHover.mode === "pair"
        ? threadSplitHover.draggedTitle
        : null,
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

function isPointInsideSplitCard(point: { x: number; y: number }): boolean {
  return (
    document
      .elementFromPoint(point.x, point.y)
      ?.closest<HTMLElement>(`[${SPLIT_CARD_ATTRIBUTE}]`) != null
  );
}

function findThreadSplitTarget(
  point: { x: number; y: number },
  draggedRef: ScopedThreadRef | null,
  fromSplitCard: boolean,
): {
  readonly element: HTMLElement;
  readonly threadRef: ScopedThreadRef;
  readonly mode: "pair" | "reorder";
} | null {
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
    groups: getSplitThreadSnapshot().groups,
    reorderWithinSameGroup: fromSplitCard,
  });
  if (action.kind === "noop") return null;
  return {
    element,
    threadRef: targetRef,
    mode: action.kind === "move" ? "reorder" : "pair",
  };
}

function resolveWorkspaceSplitDrop(
  point: { x: number; y: number },
  singleThreadRef: ScopedThreadRef | null,
): {
  readonly primaryRef: ScopedThreadRef;
  readonly action: WorkspaceSplitDropAction;
} | null {
  if (singleThreadRef === null) return null;
  const handler = getSplitWorkspaceHandler();
  if (handler === null) return null;
  const primaryRef = handler.getPrimaryRef();
  if (primaryRef === null) return null;
  const workspace = document.querySelector<HTMLElement>(`[${SPLIT_WORKSPACE_ATTRIBUTE}="true"]`);
  if (workspace === null) return null;
  const activeSplit = resolveActiveSplitGroup(getSplitThreadSnapshot().groups, primaryRef);
  const action = resolveWorkspaceSplitDropAction({
    point,
    rect: workspace.getBoundingClientRect(),
    draggedRef: singleThreadRef,
    primaryRef,
    activeGroup: activeSplit?.group ?? null,
  });
  return { primaryRef, action };
}

export function moveThreadContextDrag(
  point: { x: number; y: number },
  label: { title: string; count: number },
  threads?: ReadonlyArray<ScopedThreadRef>,
  options?: {
    readonly allowThreadTarget?: boolean;
    readonly fromSplitCard?: boolean;
  },
) {
  const target = findDropTarget(point);
  if (target !== overTarget) {
    overTarget?.removeAttribute(DROP_OVER_ATTRIBUTE);
    target?.setAttribute(DROP_OVER_ATTRIBUTE, "true");
    overTarget = target;
  }

  const singleThreadRef = threads?.length === 1 ? (threads[0] ?? null) : null;
  const fromSplitCard = options?.fromSplitCard === true;
  const threadTarget =
    target === null && options?.allowThreadTarget
      ? findThreadSplitTarget(point, singleThreadRef, fromSplitCard)
      : null;
  setOverThreadTarget(threadTarget?.element ?? null);
  setThreadSplitHover(
    threadTarget !== null
      ? {
          targetKey: scopedThreadKey(threadTarget.threadRef),
          draggedTitle: label.title,
          mode: threadTarget.mode,
        }
      : null,
  );

  let splitPreview: ThreadDragSplitPreview | null = null;
  if (threadTarget !== null) {
    clearSplitDragPreview();
    splitPreview =
      threadTarget.mode === "reorder" ? { kind: "reorder-thread" } : { kind: "pair-thread" };
  } else if (target === null && singleThreadRef !== null) {
    const resolved = resolveWorkspaceSplitDrop(point, singleThreadRef);
    const workspacePreview =
      resolved !== null ? previewFromWorkspaceDropAction(resolved.action, label.title) : null;
    if (workspacePreview !== null) {
      setSplitDragPreview(workspacePreview);
      if (workspacePreview.kind === "insert") {
        splitPreview = { kind: "insert", insertIndex: workspacePreview.insertIndex };
      } else if (workspacePreview.kind === "replace") {
        splitPreview = { kind: "replace", targetIndex: workspacePreview.targetIndex };
      } else {
        splitPreview = { kind: "move", toIndex: workspacePreview.toIndex };
      }
    } else {
      clearSplitDragPreview();
      if (
        fromSplitCard &&
        options?.allowThreadTarget &&
        !isPointInsideSplitCard(point) &&
        findSplitGroupForThread(getSplitThreadSnapshot().groups, singleThreadRef) !== null
      ) {
        splitPreview = { kind: "detach-thread" };
      }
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
    readonly fromSplitCard?: boolean;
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
  const fromSplitCard = options?.fromSplitCard === true;
  const navigate = options?.onNavigate ?? getSplitWorkspaceHandler()?.replacePrimary;

  if (options?.allowThreadTarget) {
    const threadTarget = findThreadSplitTarget(point, draggedRef, fromSplitCard);
    if (threadTarget !== null) {
      const action = resolveThreadOnThreadSplitDrop({
        draggedRef,
        targetRef: threadTarget.threadRef,
        primaryRef: getSplitWorkspaceHandler()?.getPrimaryRef() ?? null,
        groups: getSplitThreadSnapshot().groups,
        reorderWithinSameGroup: fromSplitCard,
      });
      switch (action.kind) {
        case "insert":
          insertSplitThread(action.anchorRef, action.incomingRef, action.insertIndex);
          if (action.navigateTo !== null) navigate?.(action.navigateTo);
          return true;
        case "replace":
          replaceSplitPane(action.targetRef, action.replacementRef);
          if (action.navigateTo !== null) navigate?.(action.navigateTo);
          return true;
        case "move":
          moveSplitPane(action.threadRef, action.toIndex);
          return true;
        case "focus":
          navigate?.(action.threadRef);
          return true;
        case "noop":
          break;
      }
    } else if (
      fromSplitCard &&
      !isPointInsideSplitCard(point) &&
      findSplitGroupForThread(getSplitThreadSnapshot().groups, draggedRef) !== null
    ) {
      removeThreadFromSplit(draggedRef);
      return true;
    }
  }

  const resolved = resolveWorkspaceSplitDrop(point, draggedRef);
  if (resolved === null || resolved.action.kind === "noop") return false;
  switch (resolved.action.kind) {
    case "insert":
      insertSplitThread(
        resolved.primaryRef,
        resolved.action.threadRef,
        resolved.action.insertIndex,
      );
      return true;
    case "replace": {
      const activeSplit = resolveActiveSplitGroup(
        getSplitThreadSnapshot().groups,
        resolved.primaryRef,
      );
      const targetRef = activeSplit?.group.threads[resolved.action.targetIndex] ?? null;
      if (targetRef === null) return false;
      replaceSplitPane(targetRef, resolved.action.threadRef);
      if (scopedThreadKey(targetRef) === scopedThreadKey(resolved.primaryRef)) {
        navigate?.(resolved.action.threadRef);
      }
      return true;
    }
    case "move":
      moveSplitPane(resolved.action.threadRef, resolved.action.toIndex);
      return true;
  }
}

export function threadContextDropTargetProps() {
  return { [DROP_TARGET_ATTRIBUTE]: "true" } as const;
}

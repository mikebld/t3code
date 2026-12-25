import { useAtomValue } from "@effect/atom-react";
import {
  scopedThreadKey,
  scopeProjectRef,
  scopeThreadRef,
} from "@t3tools/client-runtime/environment";
import { threadKey } from "@t3tools/client-runtime/state/entities";
import {
  resolveProjectDisplayTitle,
  selectProjectGroupingSettings,
} from "@t3tools/client-runtime/state/project-grouping";
import type { ScopedProjectRef, ScopedThreadRef } from "@t3tools/contracts/environment";
import { useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import {
  ArrowLeftRightIcon,
  AtSignIcon,
  Columns2Icon,
  Maximize2Icon,
  PlusIcon,
  RadioIcon,
  XIcon,
} from "lucide-react";
import {
  memo,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";

import { isCommandPaletteOpen } from "../commandPaletteBus";
import { ComposerHandleContext } from "../composerHandleContext";
import { useDiffPanelStore } from "../diffPanelStore";
import { isElectron } from "../env";
import { useNewThreadHandler } from "../hooks/useHandleNewThread";
import { useClientSettings } from "../hooks/useSettings";
import { useStableCallback } from "../hooks/useStableCallback";
import type { SideChatParentPanel } from "../lib/sideChatPane";
import { cn, isMacPlatform } from "../lib/utils";
import { isModelPickerOpen } from "../modelPickerVisibility";
import { useRightPanelStore } from "../rightPanelStore";
import {
  dissolveSplitGroup,
  promotePendingDraftSplit,
  registerSplitWorkspaceHandler,
  removeThreadFromSplit,
  resetSplitGroupRatios,
  resizeSplitGroupDivider,
  rotateSplitGroup,
  setPendingDraftSplit,
  useSplitThreadState,
  type SplitDragPreview,
} from "../splitThreadStore";
import {
  equalSplitRatios,
  findSplitGroupForThread,
  MAX_SPLIT_PANES,
  resolveActiveSplitGroup,
  resolveSplitShortcut,
} from "../splitThreadStore.logic";
import { useProject, useProjects, useQuietThreadShell } from "../state/entities";
import { SplitBroadcastBar } from "./SplitBroadcastBar";
import { useEnvironmentShellStatus } from "../state/shell";
import { environmentThreadShells, useEnvironmentThread } from "../state/threads";
import {
  buildThreadRouteParams,
  isThreadRouteSnapshotAuthoritative,
  resolveThreadRouteRenderState,
  type ThreadRouteTarget,
} from "../threadRoutes";
import { COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS } from "../workspaceTitlebar";
import { BackgroundThreadContext, HiddenThreadContext } from "./chat/backgroundThread";
import { SPLIT_WORKSPACE_ATTRIBUTE, THREAD_CONTEXT_DROP_EVENT } from "./chat/threadContextDrag";
import ChatView from "./ChatView";
import { ProjectFavicon } from "./ProjectFavicon";
import { ThreadRouteView, useOpenThreadFamily } from "./ThreadRouteView";
import { Button } from "./ui/button";
import { SharedTooltipTrigger } from "./ui/shared-tooltip";
import { SidebarInset } from "./ui/sidebar";

function paneOrder(index: number): number {
  return index * 3 + 1;
}

function dividerOrder(dividerIndex: number): number {
  return dividerIndex * 3 + 2;
}

function incomingSlotOrder(insertIndex: number): number {
  return insertIndex * 3;
}

function SplitIncomingSlot({
  insertIndex,
  totalAfterInsert,
  active,
  title,
}: {
  readonly insertIndex: number;
  readonly totalAfterInsert: number;
  readonly active: boolean;
  readonly title: string;
}) {
  const gt = useGT();
  const widthPercent = Math.round((100 / totalAfterInsert) * 10) / 10;
  const label =
    insertIndex === 0
      ? gt`Split left`
      : insertIndex === totalAfterInsert - 1
        ? gt`Split right`
        : gt`Split middle`;

  return (
    <div
      aria-hidden="true"
      data-split-incoming-slot={insertIndex}
      data-active={active ? "true" : undefined}
      className={cn(
        "pointer-events-none shrink-0 overflow-hidden bg-background transition-[width,opacity,padding] duration-200 ease-out",
        active ? "p-2.5 opacity-100" : "p-0 opacity-0",
      )}
      style={{
        order: incomingSlotOrder(insertIndex),
        width: active ? `${widthPercent}%` : "0%",
      }}
    >
      <div className="flex size-full min-w-40 items-center justify-center rounded-xl border border-dashed border-primary/50 bg-primary/6">
        <div className="flex max-w-64 items-center gap-2 rounded-full border border-border/70 bg-popover/95 px-3.5 py-1.5 text-xs font-medium text-foreground shadow-md">
          <Columns2Icon className="size-3.5 shrink-0 text-primary" />
          <span className="shrink-0">{label}</span>
          <span className="truncate text-muted-foreground">{title}</span>
        </div>
      </div>
    </div>
  );
}

function SplitDropOverlay({
  preview,
  ratios,
}: {
  readonly preview: Extract<SplitDragPreview, { kind: "replace" | "move" }>;
  readonly ratios: readonly number[];
}) {
  const gt = useGT();
  const targetIndex = preview.kind === "replace" ? preview.targetIndex : preview.toIndex;
  let leftPercent = 0;
  for (let index = 0; index < targetIndex; index += 1) {
    leftPercent += (ratios[index] ?? 0) * 100;
  }
  const widthPercent = (ratios[targetIndex] ?? 1 / Math.max(1, ratios.length)) * 100;
  const label = preview.kind === "move" ? gt`Move pane here` : gt`Replace pane`;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-40"
      data-split-drop-overlay
    >
      <div
        className="absolute inset-y-0 p-2.5 transition-[left,width] duration-150 ease-out"
        style={{ left: `${leftPercent}%`, width: `${widthPercent}%` }}
      >
        <div className="flex size-full items-center justify-center rounded-xl border border-dashed border-primary/50 bg-primary/8 backdrop-blur-xs">
          <div className="flex max-w-64 items-center gap-2 rounded-full border border-border/70 bg-popover/95 px-3.5 py-1.5 text-xs font-medium text-foreground shadow-md">
            <Columns2Icon className="size-3.5 shrink-0 text-primary" />
            <span className="shrink-0">{label}</span>
            <span className="truncate text-muted-foreground">{preview.title}</span>
          </div>
        </div>
      </div>
    </div>
  );
}

const SplitSecondaryPane = memo(function SplitSecondaryPane({
  threadRef,
  paneIndex,
  ratio,
  paneCount,
  isDraftSplit,
  background,
  onFocusPane,
  onSelectPane,
  onReferencePane,
  onNewThreadInSplit,
  broadcastOpen,
  onBroadcastOpenChange,
  onClosePane,
}: {
  readonly threadRef: ScopedThreadRef;
  readonly paneIndex: number;
  readonly ratio: number;
  readonly paneCount: number;
  readonly isDraftSplit: boolean;
  readonly background: boolean;
  readonly onFocusPane: (paneIndex: number) => void;
  readonly onSelectPane: (
    threadRef: ScopedThreadRef,
    options?: { readonly focusComposer?: boolean },
  ) => void;
  readonly onReferencePane: (paneIndex: number, threadRef: ScopedThreadRef, title: string) => void;
  readonly onNewThreadInSplit: (anchorRef: ScopedThreadRef, projectRef: ScopedProjectRef) => void;
  readonly broadcastOpen: boolean;
  readonly onBroadcastOpenChange: (open: boolean) => void;
  readonly onClosePane: (threadRef: ScopedThreadRef) => void;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const shell = useQuietThreadShell(threadRef);
  const shellStatus = useEnvironmentShellStatus(threadRef.environmentId);
  const bootstrapComplete = isThreadRouteSnapshotAuthoritative(shellStatus);
  const unlistedDetail = useEnvironmentThread(
    shell === null ? threadRef.environmentId : null,
    shell === null ? threadRef.threadId : null,
  );
  useOpenThreadFamily(threadRef, bootstrapComplete && shell === null);

  const hidden = useAtomValue(environmentThreadShells.hiddenThreadKeysAtom).has(
    threadKey(threadRef),
  );
  const gone =
    hidden ||
    resolveThreadRouteRenderState({
      bootstrapComplete,
      serverThreadExists: shell !== null,
      serverThreadDeleted: shell?.deletedAt != null,
      unlistedThreadDetail: unlistedDetail,
      draftThreadExists: false,
    }) === "missing";

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- removes the pane when its thread is deleted, archived, or hidden by a tag filter
  useEffect(() => {
    if (gone) onClosePane(threadRef);
  }, [gone, onClosePane, threadRef]);

  const projectRef = shell?.projectId
    ? scopeProjectRef(threadRef.environmentId, shell.projectId)
    : null;
  const project = useProject(projectRef);
  const projects = useProjects();
  const projectGroupingSettings = useClientSettings(selectProjectGroupingSettings);
  const projectLabel =
    project && !project.isScratch
      ? resolveProjectDisplayTitle(project, projects, projectGroupingSettings)
      : null;

  const focusAsPrimary = useStableCallback(() => {
    onSelectPane(threadRef);
  });

  const handlePaneClickCapture = useStableCallback((event: ReactMouseEvent<HTMLElement>) => {
    if (event.button !== 0) return;
    const target = event.target instanceof HTMLElement ? event.target : null;
    if (target === null || !event.currentTarget.contains(target)) return;
    if (target.closest("[data-split-pane-actions]")) return;
    const selection = window.getSelection();
    if (selection && !selection.isCollapsed && selection.toString().trim().length > 0) {
      return;
    }
    const clickedComposer = Boolean(
      target.closest('[contenteditable="true"], textarea, [data-thread-context-drop]'),
    );
    queueMicrotask(() => {
      onSelectPane(threadRef, { focusComposer: clickedComposer });
    });
  });

  const promoteToMain = useStableCallback(() => {
    if (isDraftSplit) setPendingDraftSplit(null);
    dissolveSplitGroup(threadRef);
    void navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(threadRef),
    });
  });

  if (gone) return null;

  const panel: SideChatParentPanel = {
    hostRef: threadRef,
    openToolDiff: (target) => {
      useDiffPanelStore.getState().selectToolCall(threadRef, target);
      useRightPanelStore.getState().open(threadRef, "diff");
      focusAsPrimary();
    },
    runShellCommand: focusAsPrimary,
  };

  const title = shell?.title.trim() || gt`Thread`;
  const broadcastShortcut = isMacPlatform(navigator.platform) ? "⌘⌥\\" : "Ctrl+Alt+\\";

  return (
    <section
      aria-label={title}
      data-side-chat-pane
      data-split-selected="false"
      data-split-pane-index={paneIndex}
      onFocusCapture={() => onFocusPane(paneIndex)}
      onClickCapture={handlePaneClickCapture}
      className="group/split-pane relative flex min-h-0 min-w-0 cursor-pointer flex-col overflow-hidden bg-background transition-colors"
      style={{ order: paneOrder(paneIndex), flex: `${ratio} 1 0%` }}
    >
      <header
        className={cn(
          "flex h-(--workspace-topbar-height) min-h-(--workspace-topbar-height) shrink-0 items-center gap-1.5 border-b border-border/50 bg-sidebar/35 px-2.5 transition-colors group-hover/split-pane:bg-sidebar/20",
          isElectron && "drag-region",
          paneIndex === 0 && COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS,
        )}
      >
        <div className="flex min-w-0 flex-1 items-center">
          <SharedTooltipTrigger
            render={
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  focusAsPrimary();
                }}
                className="flex min-w-0 max-w-full cursor-pointer items-center gap-2 rounded-sm px-1.5 py-0.5 text-left transition-colors [-webkit-app-region:no-drag] hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              />
            }
            label={gt`Click anywhere in this pane to select it`}
            side="bottom"
          >
            {project ? (
              <ProjectFavicon
                project={project}
                className="size-3.5 shrink-0 opacity-75 group-hover/split-pane:opacity-100"
              />
            ) : null}
            <span className="truncate text-sm font-medium text-muted-foreground transition-colors group-hover/split-pane:text-foreground">
              {title}
            </span>
            {projectLabel ? (
              <span className="hidden truncate text-xs text-muted-foreground/75 xl:inline">
                {projectLabel}
              </span>
            ) : null}
          </SharedTooltipTrigger>
        </div>
        <div
          data-split-pane-actions
          className="flex shrink-0 items-center gap-0.5 [-webkit-app-region:no-drag]"
        >
          <SharedTooltipTrigger
            render={
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={gt`Reference thread in active composer`}
                onClick={() => onReferencePane(paneIndex, threadRef, title)}
              />
            }
            label={gt`Reference in active composer`}
            side="bottom"
          >
            <AtSignIcon className="size-3.5" />
          </SharedTooltipTrigger>
          {!isDraftSplit && paneCount < MAX_SPLIT_PANES && projectRef !== null ? (
            <SharedTooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={gt`New thread in split`}
                  onClick={() => onNewThreadInSplit(threadRef, projectRef)}
                />
              }
              label={gt`New thread in split`}
              side="bottom"
            >
              <PlusIcon className="size-3.5" />
            </SharedTooltipTrigger>
          ) : null}
          {!isDraftSplit ? (
            <SharedTooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={gt`Broadcast prompt to all split panes`}
                  aria-expanded={broadcastOpen}
                  onClick={() => onBroadcastOpenChange(!broadcastOpen)}
                />
              }
              label={gt`Send one prompt to all ${{ count: paneCount }} panes (${{ shortcut: broadcastShortcut }})`}
              side="bottom"
            >
              <RadioIcon className="size-3.5" />
            </SharedTooltipTrigger>
          ) : null}
          {!isDraftSplit ? (
            <SharedTooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={gt`Rotate split panes`}
                  onClick={() => rotateSplitGroup(threadRef)}
                />
              }
              label={paneCount === 2 ? gt`Swap panes` : gt`Rotate panes`}
              side="bottom"
            >
              <ArrowLeftRightIcon className="size-3.5" />
            </SharedTooltipTrigger>
          ) : null}
          <SharedTooltipTrigger
            render={
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={gt`Open thread full screen`}
                onClick={promoteToMain}
              />
            }
            label={gt`Open full screen`}
            side="bottom"
          >
            <Maximize2Icon className="size-3.5" />
          </SharedTooltipTrigger>
          <SharedTooltipTrigger
            render={
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={gt`Close split pane`}
                onClick={() => onClosePane(threadRef)}
              />
            }
            label={gt`Close pane`}
            side="bottom"
          >
            <XIcon className="size-3.5" />
          </SharedTooltipTrigger>
        </div>
      </header>
      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden opacity-72 transition-opacity duration-150 group-hover/split-pane:opacity-92">
        <BackgroundThreadContext value>
          <HiddenThreadContext value={background}>
            <ComposerHandleContext value={null}>
              <ChatView
                key={scopedThreadKey(threadRef)}
                environmentId={threadRef.environmentId}
                threadId={threadRef.threadId}
                routeKind="server"
                embedded={panel}
              />
            </ComposerHandleContext>
          </HiddenThreadContext>
        </BackgroundThreadContext>
      </div>
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-20 transition-shadow group-hover/split-pane:ring-1 group-hover/split-pane:ring-inset group-hover/split-pane:ring-border/70"
      />
    </section>
  );
});

export function SplitThreadWorkspace({
  primaryTarget,
  background = false,
}: {
  readonly primaryTarget: ThreadRouteTarget;
  readonly background?: boolean;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const handleNewThread = useNewThreadHandler();
  const { groups, dragPreview, pendingDraftSplit } = useSplitThreadState();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const lastFocusedPaneRef = useRef<number>(0);
  const pendingFocusComposerKeyRef = useRef<string | null>(null);
  const [resizingDivider, setResizingDivider] = useState<number | null>(null);
  const [broadcastOpen, setBroadcastOpen] = useState(false);

  const primaryServerRef = primaryTarget.kind === "server" ? primaryTarget.threadRef : null;
  const activeDraftSplit =
    primaryTarget.kind === "draft" &&
    pendingDraftSplit !== null &&
    pendingDraftSplit.draftId === primaryTarget.draftId
      ? pendingDraftSplit
      : null;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- promotes or clears a pending new-in-split draft when the route changes
  useEffect(() => {
    if (pendingDraftSplit === null) return;
    if (primaryTarget.kind === "draft") {
      if (primaryTarget.draftId !== pendingDraftSplit.draftId) {
        setPendingDraftSplit(null);
      }
      return;
    }
    if (
      scopedThreadKey(primaryTarget.threadRef) === scopedThreadKey(pendingDraftSplit.promisedRef)
    ) {
      promotePendingDraftSplit(primaryTarget.threadRef);
    } else {
      setPendingDraftSplit(null);
    }
  }, [pendingDraftSplit, primaryTarget]);

  const activeServerSplit = resolveActiveSplitGroup(groups, primaryServerRef);

  const draftAnchorThreads: readonly ScopedThreadRef[] = (() => {
    if (activeDraftSplit === null) return [];
    const anchorGroup = findSplitGroupForThread(groups, activeDraftSplit.anchorRef);
    const list = anchorGroup ? anchorGroup.threads : [activeDraftSplit.anchorRef];
    return list.slice(0, MAX_SPLIT_PANES - 1);
  })();

  const isDraftSplit = draftAnchorThreads.length > 0;
  const paneCount = isDraftSplit
    ? draftAnchorThreads.length + 1
    : activeServerSplit !== null
      ? activeServerSplit.group.threads.length
      : 1;
  const hasSplit = paneCount >= 2;
  const canBroadcast = !background && !isDraftSplit && hasSplit;
  if (broadcastOpen && !canBroadcast) setBroadcastOpen(false);
  const primaryIndex = isDraftSplit
    ? draftAnchorThreads.length
    : (activeServerSplit?.primaryIndex ?? 0);
  const ratios = isDraftSplit
    ? equalSplitRatios(paneCount)
    : activeServerSplit !== null
      ? activeServerSplit.group.ratios
      : [1];

  const secondaryPanes: ReadonlyArray<{
    readonly threadRef: ScopedThreadRef;
    readonly index: number;
  }> = isDraftSplit
    ? draftAnchorThreads.map((threadRef, index) => ({ threadRef, index }))
    : activeServerSplit !== null
      ? activeServerSplit.group.threads.flatMap((threadRef, index) =>
          index === activeServerSplit.primaryIndex ? [] : [{ threadRef, index }],
        )
      : [];

  const getPrimaryRef = useEffectEvent(() => primaryServerRef);

  const replacePrimary = useStableCallback((threadRef: ScopedThreadRef) => {
    void navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(threadRef),
    });
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers the active chat workspace as the split-screen drop coordinator
  useEffect(() => {
    if (background) return;
    return registerSplitWorkspaceHandler({
      getPrimaryRef,
      replacePrimary,
    });
  }, [background, replacePrimary]);

  const handleFocusPane = useStableCallback((index: number) => {
    lastFocusedPaneRef.current = index;
  });

  const handleSelectPane = useStableCallback(
    (threadRef: ScopedThreadRef, options?: { readonly focusComposer?: boolean }) => {
      if (isDraftSplit) setPendingDraftSplit(null);
      if (options?.focusComposer) {
        pendingFocusComposerKeyRef.current = scopedThreadKey(threadRef);
      }
      void navigate({
        to: "/$environmentId/$threadId",
        params: buildThreadRouteParams(threadRef),
      });
    },
  );

  const handleReferencePane = useStableCallback(
    (sourceIndex: number, threadRef: ScopedThreadRef, title: string) => {
      const container = containerRef.current;
      if (!container) return;
      const targetIndex =
        lastFocusedPaneRef.current !== sourceIndex &&
        lastFocusedPaneRef.current >= 0 &&
        lastFocusedPaneRef.current < paneCount
          ? lastFocusedPaneRef.current
          : primaryIndex;
      const dropTarget = container.querySelector<HTMLElement>(
        `[data-split-pane-index="${targetIndex}"] [data-thread-context-drop]`,
      );
      if (dropTarget) {
        dropTarget.dispatchEvent(
          new CustomEvent(THREAD_CONTEXT_DROP_EVENT, {
            detail: [{ ...threadRef, title }],
          }),
        );
      }
      container
        .querySelector<HTMLElement>(
          `[data-split-pane-index="${targetIndex}"] [contenteditable="true"], [data-split-pane-index="${targetIndex}"] textarea`,
        )
        ?.focus();
    },
  );

  const handleNewThreadInSplit = useStableCallback(
    (anchorRef: ScopedThreadRef, projectRef: ScopedProjectRef) => {
      void (async () => {
        const created = await handleNewThread(projectRef);
        if (!created) return;
        setPendingDraftSplit({
          draftId: created.draftId,
          anchorRef,
          promisedRef: scopeThreadRef(projectRef.environmentId, created.threadId),
        });
      })();
    },
  );

  const handleClosePane = useStableCallback((threadRef: ScopedThreadRef) => {
    if (isDraftSplit) {
      setPendingDraftSplit(null);
      return;
    }
    removeThreadFromSplit(threadRef);
  });

  const focusComposerInPane = useStableCallback((index: number) => {
    const target = containerRef.current?.querySelector<HTMLElement>(
      `[data-split-pane-index="${index}"] [contenteditable="true"], [data-split-pane-index="${index}"] textarea`,
    );
    if (target) {
      lastFocusedPaneRef.current = index;
      target.focus();
    }
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- restores composer focus onto the newly selected split pane after navigation
  useEffect(() => {
    if (background || primaryServerRef === null) return;
    const pendingKey = pendingFocusComposerKeyRef.current;
    if (pendingKey === null || scopedThreadKey(primaryServerRef) !== pendingKey) return;
    pendingFocusComposerKeyRef.current = null;
    const frameId = window.requestAnimationFrame(() => {
      focusComposerInPane(primaryIndex);
    });
    return () => {
      window.cancelAnimationFrame(frameId);
    };
  }, [background, focusComposerInPane, primaryIndex, primaryServerRef]);

  const handleSplitShortcut = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || event.repeat) return;
    if (isCommandPaletteOpen() || isModelPickerOpen()) return;
    if (!hasSplit) return;
    const action = resolveSplitShortcut(event, isMacPlatform(navigator.platform));
    if (action === null) return;
    event.preventDefault();
    event.stopPropagation();

    if (action === "close-active") {
      if (isDraftSplit) {
        setPendingDraftSplit(null);
        return;
      }
      if (primaryServerRef === null || activeServerSplit === null) return;
      const nextPrimary =
        activeServerSplit.group.threads.length > 2
          ? (activeServerSplit.group.threads.find(
              (member) => scopedThreadKey(member) !== scopedThreadKey(primaryServerRef),
            ) ?? null)
          : null;
      removeThreadFromSplit(primaryServerRef);
      if (nextPrimary !== null) {
        void navigate({
          to: "/$environmentId/$threadId",
          params: buildThreadRouteParams(nextPrimary),
        });
      }
      return;
    }

    if (action === "broadcast") {
      if (!isDraftSplit) setBroadcastOpen(!broadcastOpen);
      return;
    }

    if (action === "rotate") {
      if (!isDraftSplit && primaryServerRef !== null) {
        rotateSplitGroup(primaryServerRef);
      }
      return;
    }

    const activeEl = document.activeElement;
    const activePaneEl =
      activeEl instanceof HTMLElement
        ? activeEl.closest<HTMLElement>("[data-split-pane-index]")
        : null;
    const currentIndex =
      activePaneEl !== null
        ? Number.parseInt(activePaneEl.dataset.splitPaneIndex ?? "", 10)
        : lastFocusedPaneRef.current;
    const safeCurrent =
      Number.isFinite(currentIndex) && currentIndex >= 0 && currentIndex < paneCount
        ? currentIndex
        : 0;
    const nextIndex =
      action === "focus-prev"
        ? (safeCurrent - 1 + paneCount) % paneCount
        : (safeCurrent + 1) % paneCount;
    const targetThread =
      !isDraftSplit && activeServerSplit !== null
        ? (activeServerSplit.group.threads[nextIndex] ?? null)
        : null;
    if (
      targetThread !== null &&
      (primaryServerRef === null ||
        scopedThreadKey(targetThread) !== scopedThreadKey(primaryServerRef))
    ) {
      handleSelectPane(targetThread, { focusComposer: true });
      return;
    }
    focusComposerInPane(nextIndex);
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- handles split-view keyboard shortcuts while a split group is active
  useEffect(() => {
    if (background || !hasSplit) return;
    window.addEventListener("keydown", handleSplitShortcut, true);
    return () => {
      window.removeEventListener("keydown", handleSplitShortcut, true);
    };
  }, [background, hasSplit]);

  const handleDividerPointerDown = (
    dividerIndex: number,
    event: ReactPointerEvent<HTMLDivElement>,
  ) => {
    if (event.button !== 0 || isDraftSplit || primaryServerRef === null) return;
    const container = containerRef.current;
    if (!container) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    setResizingDivider(dividerIndex);
    const updateFromClientX = (clientX: number) => {
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0) return;
      resizeSplitGroupDivider(primaryServerRef, dividerIndex, (clientX - rect.left) / rect.width);
    };
    const onPointerMove = (moveEvent: PointerEvent) => {
      updateFromClientX(moveEvent.clientX);
    };
    const onPointerUp = () => {
      setResizingDivider(null);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
    };
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
  };

  const incomingInsertPreview =
    !background && !isDraftSplit && paneCount < MAX_SPLIT_PANES && dragPreview?.kind === "insert"
      ? dragPreview
      : null;
  const incomingSlotIndices =
    !background && !isDraftSplit && paneCount < MAX_SPLIT_PANES
      ? Array.from({ length: paneCount + 1 }, (_, index) => index)
      : [];
  const overlayPreview =
    !background &&
    hasSplit &&
    dragPreview !== null &&
    (dragPreview.kind === "replace" || dragPreview.kind === "move")
      ? dragPreview
      : null;

  return (
    <SidebarInset
      ref={containerRef}
      {...(background ? {} : { [SPLIT_WORKSPACE_ATTRIBUTE]: "true" })}
      className={cn(
        "relative flex h-svh min-h-0 flex-row overflow-hidden overscroll-y-none md:h-dvh",
        resizingDivider !== null && "select-none",
      )}
      inert={background}
    >
      {incomingSlotIndices.map((slotIndex) => (
        <SplitIncomingSlot
          key={`incoming-slot-${slotIndex}`}
          insertIndex={slotIndex}
          totalAfterInsert={paneCount + 1}
          active={incomingInsertPreview?.insertIndex === slotIndex}
          title={incomingInsertPreview?.title ?? ""}
        />
      ))}

      <div
        data-split-primary={hasSplit || incomingInsertPreview !== null ? "true" : undefined}
        data-split-selected={hasSplit ? "true" : undefined}
        data-split-pane-index={primaryIndex}
        onFocusCapture={() => handleFocusPane(primaryIndex)}
        className={cn(
          "relative flex min-h-0 min-w-0 flex-col overflow-hidden",
          incomingInsertPreview !== null &&
            incomingInsertPreview.insertIndex <= primaryIndex &&
            "border-l border-border/60",
          incomingInsertPreview !== null &&
            incomingInsertPreview.insertIndex > primaryIndex &&
            "border-r border-border/60",
        )}
        style={{
          order: paneOrder(primaryIndex),
          flex: `${ratios[primaryIndex] ?? 1} 1 0%`,
        }}
      >
        <ThreadRouteView target={primaryTarget} background={background} bare />
        {hasSplit ? (
          <>
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 z-30 h-0.5 bg-primary"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 z-30 ring-1 ring-inset ring-primary/25"
            />
          </>
        ) : null}
      </div>

      {hasSplit
        ? Array.from({ length: paneCount - 1 }, (_, dividerIndex) => (
            <div
              key={`divider-${dividerIndex}`}
              role="separator"
              aria-orientation="vertical"
              aria-label={gt`Resize split view`}
              onPointerDown={(event) => handleDividerPointerDown(dividerIndex, event)}
              onDoubleClick={() => {
                if (!isDraftSplit && primaryServerRef !== null) {
                  resetSplitGroupRatios(primaryServerRef);
                }
              }}
              className={cn(
                "group relative z-20 w-px shrink-0 cursor-col-resize bg-border/70 transition-colors hover:bg-primary/60",
                resizingDivider === dividerIndex && "bg-primary",
              )}
              style={{ order: dividerOrder(dividerIndex) }}
            >
              <span aria-hidden="true" className="absolute inset-y-0 -left-1 -right-1" />
            </div>
          ))
        : null}

      {secondaryPanes.map(({ threadRef, index }) => (
        <SplitSecondaryPane
          key={scopedThreadKey(threadRef)}
          threadRef={threadRef}
          paneIndex={index}
          ratio={ratios[index] ?? 1 / paneCount}
          paneCount={paneCount}
          isDraftSplit={isDraftSplit}
          background={background}
          onFocusPane={handleFocusPane}
          onSelectPane={handleSelectPane}
          onReferencePane={handleReferencePane}
          onNewThreadInSplit={handleNewThreadInSplit}
          broadcastOpen={broadcastOpen}
          onBroadcastOpenChange={setBroadcastOpen}
          onClosePane={handleClosePane}
        />
      ))}

      {canBroadcast && activeServerSplit !== null ? (
        <SplitBroadcastBar
          panes={activeServerSplit.group.threads}
          open={broadcastOpen}
          onOpenChange={setBroadcastOpen}
        />
      ) : null}

      {overlayPreview !== null ? (
        <SplitDropOverlay preview={overlayPreview} ratios={ratios} />
      ) : null}
    </SidebarInset>
  );
}

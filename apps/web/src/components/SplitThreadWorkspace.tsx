import { useAtomValue } from "@effect/atom-react";
import { scopedThreadKey, scopeProjectRef } from "@t3tools/client-runtime/environment";
import { threadKey } from "@t3tools/client-runtime/state/entities";
import {
  resolveProjectDisplayTitle,
  selectProjectGroupingSettings,
} from "@t3tools/client-runtime/state/project-grouping";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { ArrowLeftRightIcon, Columns2Icon, Maximize2Icon, XIcon } from "lucide-react";
import {
  lazy,
  memo,
  Suspense,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";

import { isCommandPaletteOpen } from "../commandPaletteBus";
import { ComposerHandleContext } from "../composerHandleContext";
import { useDiffPanelStore } from "../diffPanelStore";
import { isElectron } from "../env";
import { useClientSettings } from "../hooks/useSettings";
import { useStableCallback } from "../hooks/useStableCallback";
import type { SideChatParentPanel } from "../lib/sideChatPane";
import { cn, isMacPlatform } from "../lib/utils";
import { isModelPickerOpen } from "../modelPickerVisibility";
import { useRightPanelStore } from "../rightPanelStore";
import {
  registerSplitWorkspaceHandler,
  resetSplitRatio,
  setSplitRatio,
  swapSplitPair,
  unpairSplitThread,
  useSplitThreadState,
  type SplitDragPreview,
} from "../splitThreadStore";
import {
  resolveActiveSplitForPrimary,
  resolveSplitShortcut,
  type SplitSide,
} from "../splitThreadStore.logic";
import { useProject, useProjects, useQuietThreadShell } from "../state/entities";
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
import { SPLIT_WORKSPACE_ATTRIBUTE } from "./chat/threadContextDrag";
import { ProjectFavicon } from "./ProjectFavicon";
import { ThreadRouteView, useOpenThreadFamily } from "./ThreadRouteView";
import { Button } from "./ui/button";
import { SharedTooltipTrigger } from "./ui/shared-tooltip";
import { SidebarInset } from "./ui/sidebar";

const ChatView = lazy(() => import("./ChatView"));

function SplitIncomingSlot({
  side,
  active,
  widthPercent,
  title,
}: {
  readonly side: SplitSide;
  readonly active: boolean;
  readonly widthPercent: number;
  readonly title: string;
}) {
  const gt = useGT();
  const label = side === "left" ? gt`Split left` : gt`Split right`;

  return (
    <div
      aria-hidden="true"
      data-split-incoming-slot={side}
      data-active={active ? "true" : undefined}
      className={cn(
        "pointer-events-none shrink-0 overflow-hidden bg-background transition-[width,opacity,padding] duration-200 ease-out",
        side === "left" ? "order-1" : "order-3",
        active ? "p-2.5 opacity-100" : "p-0 opacity-0",
      )}
      style={{ width: active ? `${widthPercent}%` : "0%" }}
    >
      <div className="flex size-full min-w-44 items-center justify-center rounded-xl border border-dashed border-primary/50 bg-primary/6">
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
  leftPercent,
  rightPercent,
}: {
  readonly preview: SplitDragPreview;
  readonly leftPercent: number;
  readonly rightPercent: number;
}) {
  const gt = useGT();
  const isLeft = preview.side === "left";
  const widthPercent = isLeft ? leftPercent : rightPercent;
  const label =
    preview.action === "swap"
      ? gt`Swap panes`
      : isLeft
        ? gt`Replace left pane`
        : gt`Replace right pane`;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-40"
      data-split-drop-overlay
    >
      <div
        className={cn(
          "absolute inset-y-0 p-2.5 transition-[left,right,width] duration-150 ease-out",
          isLeft ? "left-0" : "right-0",
        )}
        style={{ width: `${widthPercent}%` }}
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
  side,
  leftPercent,
  background,
}: {
  readonly threadRef: ScopedThreadRef;
  readonly side: SplitSide;
  readonly leftPercent: number;
  readonly background: boolean;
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

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- unpairs the split view when its thread is deleted, archived, or hidden by a tag filter
  useEffect(() => {
    if (gone) unpairSplitThread(threadRef);
  }, [gone, threadRef]);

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
    void navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(threadRef),
    });
  });

  const promoteToMain = useStableCallback(() => {
    unpairSplitThread(threadRef);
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
      promoteToMain();
    },
    runShellCommand: promoteToMain,
  };

  const title = shell?.title.trim() || gt`Thread`;

  return (
    <section
      aria-label={title}
      data-side-chat-pane
      data-split-pane={side}
      data-split-secondary-pane={side}
      className={cn(
        "flex min-h-0 min-w-0 flex-col overflow-hidden bg-background",
        side === "left" ? "order-1 shrink-0" : "order-3 flex-1",
      )}
      style={side === "left" ? { width: `${leftPercent}%` } : undefined}
    >
      <header
        className={cn(
          "flex h-(--workspace-topbar-height) min-h-(--workspace-topbar-height) shrink-0 items-center gap-2 border-b border-border/50 bg-background px-3",
          isElectron && "drag-region",
          side === "left" && COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS,
        )}
      >
        <div className="flex min-w-0 flex-1 items-center">
          <SharedTooltipTrigger
            render={
              <button
                type="button"
                onClick={focusAsPrimary}
                className="flex min-w-0 max-w-full cursor-pointer items-center gap-2 rounded-sm px-1.5 py-0.5 text-left transition-colors [-webkit-app-region:no-drag] hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              />
            }
            label={gt`Focus pane controls here`}
            side="bottom"
          >
            {project ? <ProjectFavicon project={project} className="size-3.5 shrink-0" /> : null}
            <span className="truncate text-sm font-medium text-foreground">{title}</span>
            {projectLabel ? (
              <span className="hidden truncate text-xs text-muted-foreground sm:inline">
                {projectLabel}
              </span>
            ) : null}
          </SharedTooltipTrigger>
        </div>
        <div className="flex shrink-0 items-center gap-0.5 [-webkit-app-region:no-drag]">
          <SharedTooltipTrigger
            render={
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={gt`Swap split panes`}
                onClick={() => swapSplitPair(threadRef)}
              />
            }
            label={gt`Swap panes`}
            side="bottom"
          >
            <ArrowLeftRightIcon className="size-3.5" />
          </SharedTooltipTrigger>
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
                onClick={() => unpairSplitThread(threadRef)}
              />
            }
            label={gt`Close split`}
            side="bottom"
          >
            <XIcon className="size-3.5" />
          </SharedTooltipTrigger>
        </div>
      </header>
      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <BackgroundThreadContext value>
          <HiddenThreadContext value={background}>
            <ComposerHandleContext value={null}>
              <Suspense fallback={null}>
                <ChatView
                  key={scopedThreadKey(threadRef)}
                  environmentId={threadRef.environmentId}
                  threadId={threadRef.threadId}
                  routeKind="server"
                  embedded={panel}
                />
              </Suspense>
            </ComposerHandleContext>
          </HiddenThreadContext>
        </BackgroundThreadContext>
      </div>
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
  const { pairs, ratio, dragPreview } = useSplitThreadState();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [resizing, setResizing] = useState(false);

  const primaryServerRef = primaryTarget.kind === "server" ? primaryTarget.threadRef : null;
  const activeSplit = resolveActiveSplitForPrimary(pairs, primaryServerRef);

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

  const hasSplit = activeSplit !== null;
  const leftPercent = Math.round(ratio * 1000) / 10;
  const rightPercent = Math.round((1 - ratio) * 1000) / 10;
  const incomingOpenPreview =
    !hasSplit && !background && dragPreview?.action === "open" ? dragPreview : null;
  const showLeftIncoming = incomingOpenPreview?.side === "left";
  const showRightIncoming = incomingOpenPreview?.side === "right";

  const handleSplitShortcut = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || event.repeat) return;
    if (isCommandPaletteOpen() || isModelPickerOpen()) return;
    if (!primaryServerRef || !hasSplit) return;
    const action = resolveSplitShortcut(event, isMacPlatform(navigator.platform));
    if (action === null) return;
    event.preventDefault();
    event.stopPropagation();
    if (action === "close") {
      unpairSplitThread(primaryServerRef);
      return;
    }
    if (action === "swap") {
      swapSplitPair(primaryServerRef);
      return;
    }
    const targetSide: SplitSide = action === "focus-left" ? "left" : "right";
    const target = containerRef.current?.querySelector<HTMLElement>(
      `[data-split-pane="${targetSide}"] [contenteditable="true"], [data-split-pane="${targetSide}"] textarea`,
    );
    target?.focus();
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- handles split-view keyboard shortcuts while a split pair is active
  useEffect(() => {
    if (background || !hasSplit) return;
    window.addEventListener("keydown", handleSplitShortcut, true);
    return () => {
      window.removeEventListener("keydown", handleSplitShortcut, true);
    };
  }, [background, hasSplit]);

  const handleDividerPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const container = containerRef.current;
    if (!container) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    setResizing(true);
    const updateFromClientX = (clientX: number) => {
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0) return;
      setSplitRatio((clientX - rect.left) / rect.width);
    };
    const onPointerMove = (moveEvent: PointerEvent) => {
      updateFromClientX(moveEvent.clientX);
    };
    const onPointerUp = () => {
      setResizing(false);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
    };
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
  };

  return (
    <SidebarInset
      ref={containerRef}
      {...(background ? {} : { [SPLIT_WORKSPACE_ATTRIBUTE]: "true" })}
      className={cn(
        "relative flex h-svh min-h-0 flex-row overflow-hidden overscroll-y-none md:h-dvh",
        resizing && "select-none",
      )}
      inert={background}
    >
      {!hasSplit && !background ? (
        <SplitIncomingSlot
          side="left"
          active={showLeftIncoming}
          widthPercent={leftPercent}
          title={incomingOpenPreview?.title ?? ""}
        />
      ) : null}

      <div
        data-split-primary={hasSplit || incomingOpenPreview !== null ? "true" : undefined}
        data-split-pane={hasSplit ? (activeSplit.side === "left" ? "right" : "left") : undefined}
        className={cn(
          "relative flex min-h-0 min-w-0 flex-col overflow-hidden",
          hasSplit
            ? activeSplit.side === "left"
              ? "order-3 flex-1"
              : "order-1 shrink-0"
            : "order-2 flex-1",
          showLeftIncoming && "border-l border-border/60",
          showRightIncoming && "border-r border-border/60",
        )}
        style={hasSplit && activeSplit.side === "right" ? { width: `${leftPercent}%` } : undefined}
      >
        <ThreadRouteView target={primaryTarget} background={background} bare />
      </div>

      {!hasSplit && !background ? (
        <SplitIncomingSlot
          side="right"
          active={showRightIncoming}
          widthPercent={rightPercent}
          title={incomingOpenPreview?.title ?? ""}
        />
      ) : null}

      {hasSplit ? (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label={gt`Resize split view`}
          onPointerDown={handleDividerPointerDown}
          onDoubleClick={resetSplitRatio}
          className={cn(
            "group relative order-2 z-20 w-px shrink-0 cursor-col-resize bg-border/70 transition-colors hover:bg-primary/60",
            resizing && "bg-primary",
          )}
        >
          <span aria-hidden="true" className="absolute inset-y-0 -left-1 -right-1" />
        </div>
      ) : null}

      {hasSplit ? (
        <SplitSecondaryPane
          threadRef={activeSplit.threadRef}
          side={activeSplit.side}
          leftPercent={leftPercent}
          background={background}
        />
      ) : null}

      {hasSplit && dragPreview !== null && !background ? (
        <SplitDropOverlay
          preview={dragPreview}
          leftPercent={leftPercent}
          rightPercent={rightPercent}
        />
      ) : null}
    </SidebarInset>
  );
}

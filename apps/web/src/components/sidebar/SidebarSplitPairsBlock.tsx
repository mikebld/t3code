import { useDraggable } from "@dnd-kit/core";
import { scopedThreadKey, scopeProjectRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import type { ScopedProjectRef, ScopedThreadRef } from "@t3tools/contracts";
import { useGT, useMessages } from "gt-react";
import { ArrowLeftRightIcon, Columns2Icon, PlusIcon, XIcon } from "lucide-react";
import { memo } from "react";

import { cn } from "../../lib/utils";
import {
  dissolveSplitGroup,
  removeThreadFromSplit,
  rotateSplitGroup,
} from "../../splitThreadStore";
import { MAX_SPLIT_PANES, splitGroupKey, type SplitGroup } from "../../splitThreadStore.logic";
import { useThreadShell } from "../../state/entities";
import { useSidebarThreadSplitHover } from "../chat/threadContextDrag";
import { ProjectFavicon } from "../ProjectFavicon";
import { resolveThreadStatusPill } from "../Sidebar.logic";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

const SPLIT_CARD_DRAG_PREFIX = "split-card:";

export function makeSplitCardDragId(threadKey: string): string {
  return `${SPLIT_CARD_DRAG_PREFIX}${threadKey}`;
}

export function isSplitCardDragId(id: string): boolean {
  return id.startsWith(SPLIT_CARD_DRAG_PREFIX);
}

export function unwrapSplitCardDragId(id: string): string {
  return isSplitCardDragId(id) ? id.slice(SPLIT_CARD_DRAG_PREFIX.length) : id;
}

export function SidebarSplitIncomingSlot({
  title,
  tall = false,
}: {
  readonly title: string;
  readonly tall?: boolean;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "flex w-1/2 shrink-0 items-center gap-1.5 overflow-hidden rounded-sm border border-dashed border-primary/55 bg-primary/10 px-2 text-xs font-medium text-primary transition-[width,opacity,padding] duration-150 ease-out starting:w-0 starting:px-0 starting:opacity-0",
        tall ? "self-stretch py-1" : "h-6",
      )}
    >
      <Columns2Icon className="size-3 shrink-0" />
      <span className="min-w-0 truncate">{title}</span>
    </span>
  );
}

function SplitGroupRow({
  threadRef,
  isFocused,
  paneNumber,
  paneCount,
  projectByKey,
  inFolder,
  onOpen,
}: {
  readonly threadRef: ScopedThreadRef;
  readonly isFocused: boolean;
  readonly paneNumber: number;
  readonly paneCount: number;
  readonly projectByKey: ReadonlyMap<string, EnvironmentProject>;
  readonly inFolder: boolean;
  readonly onOpen: (threadRef: ScopedThreadRef) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const shell = useThreadShell(threadRef);
  const threadKey = scopedThreadKey(threadRef);
  const hoveredSplitTitle = useSidebarThreadSplitHover(threadKey);
  const { listeners: dragListeners, setNodeRef: setDragNodeRef } = useDraggable({
    id: makeSplitCardDragId(threadKey),
  });
  const project =
    !inFolder && shell?.projectId
      ? (projectByKey.get(`${threadRef.environmentId}:${shell.projectId}`) ?? null)
      : null;
  const title = shell?.title.trim() || gt`Thread`;
  const statusPill = shell ? resolveThreadStatusPill({ thread: shell }) : null;

  return (
    <div
      ref={setDragNodeRef}
      data-thread-item={threadKey}
      className={cn(
        "group/split-row relative flex w-full min-w-0 items-center transition-colors data-[split-thread-over]:bg-primary/6 data-[split-thread-over]:ring-1 data-[split-thread-over]:ring-inset data-[split-thread-over]:ring-primary/45",
      )}
    >
      <button
        type="button"
        {...dragListeners}
        onClick={() => onOpen(threadRef)}
        className={cn(
          "flex w-full min-w-0 flex-1 cursor-pointer items-center gap-2 px-2.5 py-1.5 text-left text-xs transition-colors outline-hidden ring-ring hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset active:bg-sidebar-row-active",
          isFocused ? "font-medium text-sidebar-foreground" : "text-sidebar-muted-foreground",
        )}
      >
        {project ? (
          <ProjectFavicon project={project} className="size-3.5 shrink-0" />
        ) : (
          <span
            aria-hidden="true"
            className="inline-flex size-3.5 shrink-0 items-center justify-center text-3xs font-medium text-muted-foreground/70 tabular-nums"
          >
            {paneNumber}
          </span>
        )}
        <span className="min-w-0 flex-1 truncate">{title}</span>
        {hoveredSplitTitle !== null ? (
          <SidebarSplitIncomingSlot title={hoveredSplitTitle} />
        ) : statusPill ? (
          <SharedTooltipTrigger
            render={
              <span
                role="img"
                aria-label={m(statusPill.label)}
                className="inline-flex shrink-0 items-center justify-center group-hover/split-row:hidden"
              />
            }
            label={m(statusPill.label)}
            side="right"
          >
            <span
              className={cn(
                "size-1.5 rounded-full",
                statusPill.dotClass,
                statusPill.pulse && "animate-pulse",
              )}
            />
          </SharedTooltipTrigger>
        ) : isFocused ? (
          <span
            aria-hidden="true"
            className="size-1.5 shrink-0 rounded-full bg-primary/80 group-hover/split-row:hidden"
          />
        ) : null}
      </button>
      {hoveredSplitTitle === null && paneCount > 2 ? (
        <span className="mr-1 shrink-0 opacity-0 transition-opacity focus-within:opacity-100 group-hover/split-row:opacity-100 pointer-coarse:opacity-100">
          <SharedTooltipTrigger
            render={
              <Button
                variant="ghost"
                size="icon-tiny"
                aria-label={gt`Remove thread from split`}
                onClick={(event) => {
                  event.stopPropagation();
                  removeThreadFromSplit(threadRef);
                }}
              />
            }
            label={gt`Remove from split`}
          >
            <XIcon className="size-3" />
          </SharedTooltipTrigger>
        </span>
      ) : null}
    </div>
  );
}

const SplitGroupCard = memo(function SplitGroupCard({
  group,
  routeThreadKey,
  projectByKey,
  inFolder,
  onOpenThread,
  onNewThreadInSplit,
}: {
  readonly group: SplitGroup;
  readonly routeThreadKey: string | null;
  readonly projectByKey: ReadonlyMap<string, EnvironmentProject>;
  readonly inFolder: boolean;
  readonly onOpenThread: (threadRef: ScopedThreadRef) => void;
  readonly onNewThreadInSplit: (anchorRef: ScopedThreadRef, projectRef: ScopedProjectRef) => void;
}) {
  const gt = useGT();
  const anchorRef = group.threads[0]!;
  const anchorShell = useThreadShell(anchorRef);
  const anchorProjectRef = anchorShell?.projectId
    ? scopeProjectRef(anchorRef.environmentId, anchorShell.projectId)
    : null;
  const isActiveGroup = group.threads.some((member) => scopedThreadKey(member) === routeThreadKey);
  const canAddPane = group.threads.length < MAX_SPLIT_PANES && anchorProjectRef !== null;

  return (
    <div
      data-sidebar-split-pair={splitGroupKey(group)}
      data-active={isActiveGroup ? "true" : undefined}
      className={cn(
        "group/split-pair relative overflow-hidden rounded-lg border transition-colors",
        isActiveGroup
          ? "border-primary/40 bg-sidebar-row-selected/50"
          : "border-sidebar-border/80 bg-sidebar-control-surface/40",
      )}
    >
      <div className="flex items-center justify-between gap-1 border-b border-sidebar-border/50 px-2.5 py-1">
        <span className="inline-flex items-center gap-1.5 text-3xs font-medium text-muted-foreground">
          <Columns2Icon className={cn("size-3", isActiveGroup && "text-primary")} />
          <span>{gt`Split`}</span>
          {group.threads.length > 2 ? (
            <span className="rounded-sm bg-muted/70 px-1 text-3xs tabular-nums">
              {group.threads.length}
            </span>
          ) : null}
        </span>
        <span className="flex items-center gap-0.5 opacity-0 transition-opacity focus-within:opacity-100 group-hover/split-pair:opacity-100 pointer-coarse:opacity-100">
          {canAddPane ? (
            <SharedTooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-tiny"
                  aria-label={gt`New thread in split`}
                  onClick={(event) => {
                    event.stopPropagation();
                    onNewThreadInSplit(anchorRef, anchorProjectRef);
                  }}
                />
              }
              label={gt`New thread in split`}
            >
              <PlusIcon className="size-3" />
            </SharedTooltipTrigger>
          ) : null}
          <SharedTooltipTrigger
            render={
              <Button
                variant="ghost"
                size="icon-tiny"
                aria-label={gt`Rotate split panes`}
                onClick={(event) => {
                  event.stopPropagation();
                  rotateSplitGroup(anchorRef);
                }}
              />
            }
            label={group.threads.length === 2 ? gt`Swap panes` : gt`Rotate panes`}
          >
            <ArrowLeftRightIcon className="size-3" />
          </SharedTooltipTrigger>
          <SharedTooltipTrigger
            render={
              <Button
                variant="ghost"
                size="icon-tiny"
                aria-label={gt`Unsplit threads`}
                onClick={(event) => {
                  event.stopPropagation();
                  dissolveSplitGroup(anchorRef);
                }}
              />
            }
            label={gt`Unsplit`}
          >
            <XIcon className="size-3" />
          </SharedTooltipTrigger>
        </span>
      </div>
      <div className="flex flex-col divide-y divide-sidebar-border/50">
        {group.threads.map((threadRef, index) => (
          <SplitGroupRow
            key={scopedThreadKey(threadRef)}
            threadRef={threadRef}
            isFocused={routeThreadKey === scopedThreadKey(threadRef)}
            paneNumber={index + 1}
            paneCount={group.threads.length}
            projectByKey={projectByKey}
            inFolder={inFolder}
            onOpen={onOpenThread}
          />
        ))}
      </div>
    </div>
  );
});

export const SidebarSplitPairsBlock = memo(function SidebarSplitPairsBlock({
  groups,
  routeThreadKey,
  projectByKey,
  inFolder = false,
  onOpenThread,
  onNewThreadInSplit,
}: {
  readonly groups: readonly SplitGroup[];
  readonly routeThreadKey: string | null;
  readonly projectByKey: ReadonlyMap<string, EnvironmentProject>;
  readonly inFolder?: boolean;
  readonly onOpenThread: (threadRef: ScopedThreadRef) => void;
  readonly onNewThreadInSplit: (anchorRef: ScopedThreadRef, projectRef: ScopedProjectRef) => void;
}) {
  if (groups.length === 0) return null;

  return (
    <li
      role="presentation"
      className={cn("list-none flex flex-col gap-1.5", inFolder ? "my-1 pl-3" : "mb-1.5")}
    >
      {groups.map((group) => (
        <SplitGroupCard
          key={splitGroupKey(group)}
          group={group}
          routeThreadKey={routeThreadKey}
          projectByKey={projectByKey}
          inFolder={inFolder}
          onOpenThread={onOpenThread}
          onNewThreadInSplit={onNewThreadInSplit}
        />
      ))}
    </li>
  );
});

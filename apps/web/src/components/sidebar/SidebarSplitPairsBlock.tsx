import { useDraggable } from "@dnd-kit/core";
import { scopedThreadKey, scopeProjectRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import type { ScopedProjectRef, ScopedThreadRef } from "@t3tools/contracts/environment";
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

function SplitGroupSegment({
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
  const tooltipLabel = statusPill ? `${title} · ${m(statusPill.label)}` : title;

  return (
    <div
      ref={setDragNodeRef}
      data-thread-item={threadKey}
      className={cn(
        "group/split-row relative flex h-7 min-w-0 items-center rounded-md transition-colors data-[split-thread-over]:bg-primary/12 data-[split-thread-over]:ring-1 data-[split-thread-over]:ring-inset data-[split-thread-over]:ring-primary/50",
        isFocused
          ? "bg-sidebar-row-active text-sidebar-foreground ring-1 ring-inset ring-sidebar-border/90 shadow-2xs"
          : "text-sidebar-muted-foreground hover:bg-sidebar-row-hover hover:text-sidebar-foreground",
      )}
    >
      <SharedTooltipTrigger
        render={
          <button
            type="button"
            {...dragListeners}
            onClick={() => onOpen(threadRef)}
            className="flex h-full w-full min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded-md px-2 text-left outline-hidden ring-ring focus-visible:ring-2 focus-visible:ring-inset"
          />
        }
        label={tooltipLabel}
        side="bottom"
      >
        {hoveredSplitTitle !== null ? (
          <span className="flex min-w-0 flex-1 items-center gap-1 text-3xs font-medium text-primary">
            <Columns2Icon className="size-3 shrink-0" />
            <span className="min-w-0 truncate">{hoveredSplitTitle}</span>
          </span>
        ) : (
          <>
            {project ? (
              <ProjectFavicon project={project} className="size-3.5 shrink-0" />
            ) : (
              <span
                aria-hidden="true"
                className="inline-flex size-3.5 shrink-0 items-center justify-center rounded-xs bg-muted/60 text-3xs font-medium text-muted-foreground tabular-nums"
              >
                {paneNumber}
              </span>
            )}
            <span
              className={cn(
                "min-w-0 flex-1 truncate",
                paneCount > 2 ? "text-3xs" : "text-2xs",
                isFocused && "font-medium",
              )}
            >
              {title}
            </span>
            {statusPill ? (
              <span
                role="img"
                aria-label={m(statusPill.label)}
                className={cn(
                  "inline-flex shrink-0 items-center justify-center",
                  paneCount > 2 && "group-hover/split-row:hidden",
                )}
              >
                <span
                  className={cn(
                    "size-1.5 rounded-full",
                    statusPill.dotClass,
                    statusPill.pulse && "animate-pulse",
                  )}
                />
              </span>
            ) : null}
          </>
        )}
      </SharedTooltipTrigger>

      {hoveredSplitTitle === null && paneCount > 2 ? (
        <span className="mr-0.5 hidden shrink-0 group-hover/split-row:flex focus-within:flex pointer-coarse:flex">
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
            <XIcon className="size-2.5" />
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
        "group/split-pair relative rounded-lg border p-0.5 transition-colors",
        isActiveGroup
          ? "border-sidebar-border bg-sidebar-control-surface/85 shadow-2xs"
          : "border-sidebar-border/65 bg-sidebar-control-surface/40 hover:border-sidebar-border",
      )}
    >
      <div
        className={cn(
          "grid items-center gap-0.5",
          group.threads.length === 2 ? "grid-cols-2" : "grid-cols-3",
        )}
      >
        {group.threads.map((threadRef, index) => (
          <SplitGroupSegment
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

      <span className="pointer-events-none absolute inset-y-0.5 right-0.5 z-10 flex items-center gap-0.5 rounded-md border border-sidebar-border bg-sidebar/95 px-0.5 opacity-0 shadow-sm backdrop-blur-sm transition-opacity focus-within:pointer-events-auto focus-within:opacity-100 group-hover/split-pair:pointer-events-auto group-hover/split-pair:opacity-100 pointer-coarse:pointer-events-auto pointer-coarse:opacity-100">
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

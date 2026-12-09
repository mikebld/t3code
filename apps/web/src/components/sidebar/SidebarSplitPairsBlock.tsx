import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { useGT, useMessages } from "gt-react";
import { ArrowLeftRightIcon, Columns2Icon, XIcon } from "lucide-react";
import { memo } from "react";

import { cn } from "../../lib/utils";
import { swapSplitPair, unpairSplitThread } from "../../splitThreadStore";
import { splitPairKey, type SplitPair } from "../../splitThreadStore.logic";
import { useThreadShell } from "../../state/entities";
import { useSidebarThreadSplitHover } from "../chat/threadContextDrag";
import { ProjectFavicon } from "../ProjectFavicon";
import { resolveThreadStatusPill } from "../Sidebar.logic";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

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

function SplitPairHalfRow({
  threadRef,
  isFocused,
  sideLabel,
  projectByKey,
  inFolder,
  onOpen,
}: {
  readonly threadRef: ScopedThreadRef;
  readonly isFocused: boolean;
  readonly sideLabel: string;
  readonly projectByKey: ReadonlyMap<string, EnvironmentProject>;
  readonly inFolder: boolean;
  readonly onOpen: (threadRef: ScopedThreadRef) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const shell = useThreadShell(threadRef);
  const threadKey = scopedThreadKey(threadRef);
  const hoveredSplitTitle = useSidebarThreadSplitHover(threadKey);
  const project =
    !inFolder && shell?.projectId
      ? (projectByKey.get(`${threadRef.environmentId}:${shell.projectId}`) ?? null)
      : null;
  const title = shell?.title.trim() || gt`Thread`;
  const statusPill = shell ? resolveThreadStatusPill({ thread: shell }) : null;

  return (
    <button
      type="button"
      data-thread-item={threadKey}
      onClick={() => onOpen(threadRef)}
      className={cn(
        "flex w-full min-w-0 cursor-pointer items-center gap-2 px-2.5 py-1.5 text-left text-xs transition-colors outline-hidden ring-ring hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset active:bg-sidebar-row-active data-[split-thread-over]:bg-primary/6 data-[split-thread-over]:ring-1 data-[split-thread-over]:ring-inset data-[split-thread-over]:ring-primary/45",
        isFocused ? "font-medium text-sidebar-foreground" : "text-sidebar-muted-foreground",
      )}
    >
      {project ? (
        <ProjectFavicon project={project} className="size-3.5 shrink-0" />
      ) : (
        <span
          aria-hidden="true"
          className="inline-flex size-3.5 shrink-0 items-center justify-center text-3xs font-medium text-muted-foreground/70"
        >
          {sideLabel}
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
              className="inline-flex shrink-0 items-center justify-center"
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
        <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-primary/80" />
      ) : null}
    </button>
  );
}

const SplitPairCard = memo(function SplitPairCard({
  pair,
  routeThreadKey,
  projectByKey,
  inFolder,
  onOpenThread,
}: {
  readonly pair: SplitPair;
  readonly routeThreadKey: string | null;
  readonly projectByKey: ReadonlyMap<string, EnvironmentProject>;
  readonly inFolder: boolean;
  readonly onOpenThread: (threadRef: ScopedThreadRef) => void;
}) {
  const gt = useGT();
  const leftKey = scopedThreadKey(pair.left);
  const rightKey = scopedThreadKey(pair.right);
  const leftFocused = routeThreadKey === leftKey;
  const rightFocused = routeThreadKey === rightKey;
  const isActivePair = leftFocused || rightFocused;

  return (
    <div
      data-sidebar-split-pair={splitPairKey(pair)}
      data-active={isActivePair ? "true" : undefined}
      className={cn(
        "group/split-pair relative overflow-hidden rounded-lg border transition-colors",
        isActivePair
          ? "border-primary/40 bg-sidebar-row-selected/50"
          : "border-sidebar-border/80 bg-sidebar-control-surface/40",
      )}
    >
      <div className="flex items-center justify-between gap-1 border-b border-sidebar-border/50 px-2.5 py-1">
        <span className="inline-flex items-center gap-1.5 text-3xs font-medium text-muted-foreground">
          <Columns2Icon className={cn("size-3", isActivePair && "text-primary")} />
          <span>{gt`Split`}</span>
        </span>
        <span className="flex items-center gap-0.5 opacity-0 transition-opacity focus-within:opacity-100 group-hover/split-pair:opacity-100 pointer-coarse:opacity-100">
          <SharedTooltipTrigger
            render={
              <Button
                variant="ghost"
                size="icon-tiny"
                aria-label={gt`Swap split panes`}
                onClick={(event) => {
                  event.stopPropagation();
                  swapSplitPair(pair.left);
                }}
              />
            }
            label={gt`Swap panes`}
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
                  unpairSplitThread(pair.left);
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
        <SplitPairHalfRow
          threadRef={pair.left}
          isFocused={leftFocused}
          sideLabel={gt({ context: "left split pane initial" })`L`}
          projectByKey={projectByKey}
          inFolder={inFolder}
          onOpen={onOpenThread}
        />
        <SplitPairHalfRow
          threadRef={pair.right}
          isFocused={rightFocused}
          sideLabel={gt({ context: "right split pane initial" })`R`}
          projectByKey={projectByKey}
          inFolder={inFolder}
          onOpen={onOpenThread}
        />
      </div>
    </div>
  );
});

export const SidebarSplitPairsBlock = memo(function SidebarSplitPairsBlock({
  pairs,
  routeThreadKey,
  projectByKey,
  inFolder = false,
  onOpenThread,
}: {
  readonly pairs: readonly SplitPair[];
  readonly routeThreadKey: string | null;
  readonly projectByKey: ReadonlyMap<string, EnvironmentProject>;
  readonly inFolder?: boolean;
  readonly onOpenThread: (threadRef: ScopedThreadRef) => void;
}) {
  if (pairs.length === 0) return null;

  return (
    <li
      role="presentation"
      className={cn("list-none flex flex-col gap-1.5", inFolder ? "my-1 pl-3" : "mb-1.5")}
    >
      {pairs.map((pair) => (
        <SplitPairCard
          key={splitPairKey(pair)}
          pair={pair}
          routeThreadKey={routeThreadKey}
          projectByKey={projectByKey}
          inFolder={inFolder}
          onOpenThread={onOpenThread}
        />
      ))}
    </li>
  );
});

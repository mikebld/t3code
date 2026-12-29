import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { useGT } from "gt-react";
import { BellDotIcon, CheckCheckIcon, XIcon } from "lucide-react";
import { memo, useEffect, useRef } from "react";

import { PullRequestGlyph } from "~/components/pullRequest/pullRequestIcons";
import { useNowMinute } from "../../hooks/useNowMinute";
import { cn } from "../../lib/utils";
import { useServerConfigs } from "../../state/entities";
import { environmentPresentations, environmentSummaries } from "../../state/presentation";
import { EnvironmentMachineIcon } from "../EnvironmentMachineIcon";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import {
  compactMachineChipLabel,
  EMPTY_SIDEBAR_QUICK_FILTERS,
  hasActiveSidebarQuickFilters,
  threadHasOpenPullRequest,
  threadNeedsAttention,
  type SidebarQuickFilterState,
} from "./SidebarQuickFilters.logic";
import { hasFreshUnseenCompletion } from "./unreadExpiry.logic";
import { markAllUnseenCompletionsRead, useUnreadExpiredBefore } from "./unreadExpiryStore";

export const SidebarQuickFilters = memo(function SidebarQuickFilters({
  threads,
  filter,
  onChange,
}: {
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
  readonly filter: SidebarQuickFilterState;
  readonly onChange: (next: SidebarQuickFilterState) => void;
}) {
  const gt = useGT();
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const configs = useServerConfigs();
  const presentations = useAtomValue(environmentPresentations.presentationsAtom);
  const machineById = useAtomValue(environmentSummaries.machineByIdAtom);
  const unreadExpiredBefore = useUnreadExpiredBefore();

  const connectedMachines = [...configs]
    .filter(([envId]) => presentations.get(envId)?.connection.phase === "connected")
    .map(([environmentId, config]) => ({
      environmentId,
      label: config.environment.label,
      shortLabel: compactMachineChipLabel(config.environment.label),
      machine: machineById.get(environmentId) ?? ("server" as const),
    }));

  const nowIso = `${useNowMinute()}:00.000Z`;
  let needsYouCount = 0;
  let freshUnseenCount = 0;
  let openPrCount = 0;
  for (const thread of threads) {
    if (threadNeedsAttention(thread, nowIso, unreadExpiredBefore)) {
      needsYouCount += 1;
      if (
        !thread.hasPendingApprovals &&
        !thread.hasPendingUserInput &&
        hasFreshUnseenCompletion(thread, unreadExpiredBefore)
      ) {
        freshUnseenCount += 1;
      }
    }
    if (threadHasOpenPullRequest(thread)) openPrCount += 1;
  }

  const showMachines = connectedMachines.length > 1;
  const showNeedsYou = needsYouCount > 0 || filter.needsYou;
  const showPr = openPrCount > 0 || filter.hasPr;
  const showStrip = showMachines || showNeedsYou || showPr;
  const active = hasActiveSidebarQuickFilters(filter);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- converts vertical wheel gestures over the horizontal chip strip into left/right scrolling
  useEffect(() => {
    if (!showStrip) return;
    const container = scrollContainerRef.current;
    if (!container) return;
    const onWheel = (event: WheelEvent) => {
      if (container.scrollWidth <= container.clientWidth) return;
      if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
      event.preventDefault();
      container.scrollLeft += event.deltaY;
    };
    container.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      container.removeEventListener("wheel", onWheel);
    };
  }, [showStrip]);

  if (!showStrip) return null;

  const toggleEnvironment = (environmentId: EnvironmentId) => {
    onChange({
      ...filter,
      environmentId: filter.environmentId === environmentId ? null : environmentId,
    });
  };

  const chipBase =
    "inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md border px-1.5 py-0.5 text-3xs font-medium transition-colors outline-hidden ring-ring focus-visible:ring-2 focus-visible:ring-inset";

  return (
    <div
      ref={scrollContainerRef}
      data-sidebar-quick-filters
      className="mt-1.5 flex items-center gap-1 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      {showNeedsYou ? (
        <button
          type="button"
          aria-pressed={filter.needsYou}
          onClick={() => onChange({ ...filter, needsYou: !filter.needsYou })}
          className={cn(
            chipBase,
            filter.needsYou
              ? "border-warning/50 bg-warning/16 text-warning-foreground"
              : "border-sidebar-border/70 bg-sidebar/55 text-muted-foreground hover:bg-sidebar-row-hover hover:text-sidebar-foreground",
          )}
        >
          <BellDotIcon className="size-2.5 shrink-0" />
          <span>{gt`Needs you`}</span>
          {needsYouCount > 0 ? (
            <span className="font-mono tabular-nums opacity-80">{needsYouCount}</span>
          ) : null}
        </button>
      ) : null}

      {showMachines
        ? connectedMachines.map((machine) => {
            const selected = filter.environmentId === machine.environmentId;
            return (
              <SharedTooltipTrigger
                key={machine.environmentId}
                render={
                  <button
                    type="button"
                    aria-pressed={selected}
                    onClick={() => toggleEnvironment(machine.environmentId)}
                    className={cn(
                      chipBase,
                      selected
                        ? "border-primary/50 bg-primary/14 text-primary"
                        : "border-sidebar-border/70 bg-sidebar/55 text-muted-foreground hover:bg-sidebar-row-hover hover:text-sidebar-foreground",
                    )}
                  />
                }
                label={machine.label}
                side="bottom"
              >
                <EnvironmentMachineIcon kind={machine.machine} className="size-2.5 shrink-0" />
                <span className="max-w-20 truncate">{machine.shortLabel}</span>
              </SharedTooltipTrigger>
            );
          })
        : null}

      {showPr ? (
        <button
          type="button"
          aria-pressed={filter.hasPr}
          onClick={() => onChange({ ...filter, hasPr: !filter.hasPr })}
          className={cn(
            chipBase,
            filter.hasPr
              ? "border-success/50 bg-success/16 text-success-foreground"
              : "border-sidebar-border/70 bg-sidebar/55 text-muted-foreground hover:bg-sidebar-row-hover hover:text-sidebar-foreground",
          )}
        >
          <PullRequestGlyph.pullRequest className="size-2.5 shrink-0" />
          <span>{gt`PR`}</span>
          {openPrCount > 0 ? (
            <span className="font-mono tabular-nums opacity-80">{openPrCount}</span>
          ) : null}
        </button>
      ) : null}

      {filter.needsYou && freshUnseenCount > 0 ? (
        <SharedTooltipTrigger
          render={
            <button
              type="button"
              aria-label={gt`Mark all finished threads as read`}
              onClick={() => markAllUnseenCompletionsRead()}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md border border-sidebar-border/70 bg-sidebar/55 px-1.5 py-0.5 text-3xs font-medium text-muted-foreground transition-colors outline-hidden ring-ring hover:bg-sidebar-row-hover hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-inset"
            />
          }
          label={gt`Clear finished unread badges`}
          side="bottom"
        >
          <CheckCheckIcon className="size-2.5 shrink-0" />
          <span>{gt`Read`}</span>
        </SharedTooltipTrigger>
      ) : null}

      {active ? (
        <button
          type="button"
          aria-label={gt`Clear sidebar filters`}
          onClick={() => onChange(EMPTY_SIDEBAR_QUICK_FILTERS)}
          className="inline-flex shrink-0 cursor-pointer items-center gap-0.5 rounded-md px-1 py-0.5 text-3xs text-muted-foreground transition-colors outline-hidden ring-ring hover:bg-sidebar-row-hover hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-inset"
        >
          <XIcon className="size-2.5" />
        </button>
      ) : null}
    </div>
  );
});

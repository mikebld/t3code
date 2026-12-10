import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/models";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { ChevronDownIcon, ChevronUpIcon } from "lucide-react";
import {
  memo,
  useEffect,
  useState,
  type MouseEvent as ReactMouseEvent,
  type RefObject,
} from "react";

import { cn } from "../../lib/utils";
import { ProjectFavicon } from "../ProjectFavicon";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import {
  resolveLiveStripAutoMinimized,
  selectLiveAgentThreads,
  type LiveAgentPriority,
} from "./SidebarLiveAgentsStrip.logic";

function priorityBadgeStyle(priority: LiveAgentPriority): {
  readonly dotClass: string;
  readonly textClass: string;
  readonly pulse: boolean;
} {
  switch (priority) {
    case "approval":
      return {
        dotClass: "bg-warning",
        textClass: "text-warning-foreground",
        pulse: false,
      };
    case "input":
      return {
        dotClass: "bg-primary",
        textClass: "text-primary",
        pulse: false,
      };
    case "working":
      return {
        dotClass: "bg-info",
        textClass: "text-info-foreground",
        pulse: true,
      };
  }
}

const MAX_MINIMIZED_PILLS = 5;

export const SidebarLiveAgentsStrip = memo(function SidebarLiveAgentsStrip({
  threads,
  routeThreadKey,
  projectByKey,
  scrollAnchorRef,
  onOpenThread,
  onAltClickThread,
}: {
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
  readonly routeThreadKey: string | null;
  readonly projectByKey: ReadonlyMap<string, EnvironmentProject>;
  readonly scrollAnchorRef: RefObject<HTMLElement | null>;
  readonly onOpenThread: (threadRef: ScopedThreadRef) => void;
  readonly onAltClickThread: (threadRef: ScopedThreadRef) => void;
}) {
  const gt = useGT();
  const [autoMinimized, setAutoMinimized] = useState(false);
  const [manualOverride, setManualOverride] = useState<"expanded" | "minimized" | null>(null);

  const entries = selectLiveAgentThreads(threads);
  const hasEntries = entries.length > 0;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- auto-minimizes the sticky live strip when the thread list scrolls down
  useEffect(() => {
    if (!hasEntries) return;
    const anchor = scrollAnchorRef.current;
    const viewport = anchor?.closest<HTMLElement>('[data-slot="scroll-area-viewport"]') ?? null;
    if (!viewport) return;

    const handleScroll = () => {
      setAutoMinimized((current) => {
        const next = resolveLiveStripAutoMinimized({
          currentlyMinimized: current,
          scrollTop: viewport.scrollTop,
          scrollHeight: viewport.scrollHeight,
          clientHeight: viewport.clientHeight,
        });
        if (!next && current) {
          setManualOverride(null);
        }
        return next;
      });
    };

    handleScroll();
    viewport.addEventListener("scroll", handleScroll, { passive: true });
    return () => {
      viewport.removeEventListener("scroll", handleScroll);
    };
  }, [hasEntries, scrollAnchorRef]);

  if (!hasEntries) return null;

  const isMinimized =
    manualOverride === "minimized" ? true : manualOverride === "expanded" ? false : autoMinimized;

  const hasAttention = entries.some((entry) => entry.priority !== "working");
  const attentionCount = entries.filter((entry) => entry.priority !== "working").length;

  const priorityLabel = (priority: LiveAgentPriority) => {
    switch (priority) {
      case "approval":
        return gt`Approval`;
      case "input":
        return gt`Input`;
      case "working":
        return gt`Working`;
    }
  };

  const toggleMinimized = () => {
    setManualOverride(isMinimized ? "expanded" : "minimized");
  };

  const handleEntryClick = (ref: ScopedThreadRef, event: ReactMouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    if (event.altKey && !event.metaKey && !event.ctrlKey && !event.shiftKey) {
      event.preventDefault();
      onAltClickThread(ref);
      return;
    }
    onOpenThread(ref);
  };

  if (isMinimized) {
    const shownEntries = entries.slice(0, MAX_MINIMIZED_PILLS);
    const extraCount = entries.length - shownEntries.length;

    return (
      <div className="mt-1.5" data-sidebar-live-agents="minimized">
        <div
          className={cn(
            "flex items-center gap-1.5 rounded-lg border px-2 py-1 backdrop-blur-xs transition-colors",
            hasAttention
              ? "border-warning/40 bg-warning-surface/50"
              : "border-sidebar-border/80 bg-sidebar/65",
          )}
        >
          <button
            type="button"
            onClick={toggleMinimized}
            aria-expanded={false}
            aria-label={gt`Expand live agents`}
            className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-sm px-0.5 py-0.5 text-3xs font-medium text-muted-foreground transition-colors outline-hidden ring-ring hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-inset"
          >
            <span
              aria-hidden="true"
              className={cn(
                "size-1.5 rounded-full",
                hasAttention ? "bg-warning" : "animate-pulse bg-info",
              )}
            />
            <span>{gt`Live`}</span>
            <span className="rounded-sm bg-muted/70 px-1 text-3xs tabular-nums">
              {entries.length}
            </span>
          </button>

          <div className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden">
            {shownEntries.map((entry) => {
              const ref = scopeThreadRef(entry.thread.environmentId, entry.thread.id);
              const project =
                projectByKey.get(`${entry.thread.environmentId}:${entry.thread.projectId}`) ?? null;
              const style = priorityBadgeStyle(entry.priority);
              const isActive = routeThreadKey === entry.threadKey;
              const title = entry.thread.title.trim() || gt`Thread`;

              return (
                <SharedTooltipTrigger
                  key={entry.threadKey}
                  render={
                    <button
                      type="button"
                      aria-label={`${title} · ${priorityLabel(entry.priority)}`}
                      onClick={(event) => handleEntryClick(ref, event)}
                      className={cn(
                        "relative inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-sm transition-colors outline-hidden ring-ring hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset",
                        isActive && "bg-sidebar-row-active ring-1 ring-inset ring-sidebar-border",
                      )}
                    />
                  }
                  label={`${title} · ${priorityLabel(entry.priority)} · ${gt`⌥-click to split`}`}
                  side="bottom"
                >
                  {project ? (
                    <ProjectFavicon project={project} className="size-3.5 shrink-0" />
                  ) : (
                    <span
                      aria-hidden="true"
                      className={cn("size-2 rounded-full", style.dotClass)}
                    />
                  )}
                  <span
                    aria-hidden="true"
                    className={cn(
                      "absolute right-0 bottom-0 size-1.5 rounded-full ring-1 ring-sidebar",
                      style.dotClass,
                      style.pulse && "animate-pulse",
                    )}
                  />
                </SharedTooltipTrigger>
              );
            })}
            {extraCount > 0 ? (
              <span className="text-3xs text-muted-foreground tabular-nums">{`+${extraCount}`}</span>
            ) : null}
          </div>

          {attentionCount > 0 ? (
            <span className="shrink-0 text-3xs font-medium text-warning-foreground tabular-nums">
              {attentionCount === 1 ? gt`Needs you` : gt`${{ count: attentionCount }} need you`}
            </span>
          ) : null}

          <button
            type="button"
            onClick={toggleMinimized}
            aria-label={gt`Expand live agents`}
            className="inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-sm text-muted-foreground transition-colors outline-hidden ring-ring hover:bg-sidebar-row-hover hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-inset"
          >
            <ChevronDownIcon className="size-3" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mt-1.5" data-sidebar-live-agents="expanded">
      <div
        className={cn(
          "overflow-hidden rounded-lg border backdrop-blur-xs transition-colors",
          hasAttention
            ? "border-warning/40 bg-warning-surface/50"
            : "border-sidebar-border/80 bg-sidebar/65",
        )}
      >
        <div className="flex items-center justify-between gap-1 border-b border-sidebar-border/50 px-2.5 py-1">
          <button
            type="button"
            onClick={toggleMinimized}
            aria-expanded
            aria-label={gt`Minimize live agents`}
            className="inline-flex cursor-pointer items-center gap-1.5 text-3xs font-medium text-muted-foreground transition-colors outline-hidden ring-ring hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-inset"
          >
            <span
              aria-hidden="true"
              className={cn(
                "size-1.5 rounded-full",
                hasAttention ? "bg-warning" : "animate-pulse bg-info",
              )}
            />
            <span>{gt`Live`}</span>
            <span className="rounded-sm bg-muted/70 px-1 text-3xs tabular-nums">
              {entries.length}
            </span>
          </button>
          <span className="flex items-center gap-1.5">
            <span className="text-3xs text-muted-foreground/70">{gt`⌥-click to split`}</span>
            <button
              type="button"
              onClick={toggleMinimized}
              aria-label={gt`Minimize live agents`}
              className="inline-flex size-4 cursor-pointer items-center justify-center rounded-sm text-muted-foreground/70 transition-colors outline-hidden ring-ring hover:bg-sidebar-row-hover hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-inset"
            >
              <ChevronUpIcon className="size-3" />
            </button>
          </span>
        </div>
        <div className="flex max-h-40 flex-col divide-y divide-sidebar-border/40 overflow-y-auto">
          {entries.map((entry) => {
            const ref = scopeThreadRef(entry.thread.environmentId, entry.thread.id);
            const project =
              projectByKey.get(`${entry.thread.environmentId}:${entry.thread.projectId}`) ?? null;
            const style = priorityBadgeStyle(entry.priority);
            const isActive = routeThreadKey === entry.threadKey;
            return (
              <button
                key={entry.threadKey}
                type="button"
                onClick={(event) => handleEntryClick(ref, event)}
                className={cn(
                  "flex w-full min-w-0 cursor-pointer items-center gap-2 px-2.5 py-1 text-left text-xs transition-colors outline-hidden ring-ring hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset active:bg-sidebar-row-active",
                  isActive
                    ? "bg-sidebar-row-active/60 font-medium text-sidebar-foreground"
                    : "text-sidebar-muted-foreground",
                )}
              >
                {project ? (
                  <ProjectFavicon project={project} className="size-3.5 shrink-0" />
                ) : (
                  <span
                    aria-hidden="true"
                    className={cn("size-1.5 shrink-0 rounded-full", style.dotClass)}
                  />
                )}
                <span className="min-w-0 flex-1 truncate">
                  {entry.thread.title.trim() || gt`Thread`}
                </span>
                <span
                  className={cn(
                    "inline-flex shrink-0 items-center gap-1 text-3xs font-medium",
                    style.textClass,
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      "size-1.5 rounded-full",
                      style.dotClass,
                      style.pulse && "animate-pulse",
                    )}
                  />
                  <span>{priorityLabel(entry.priority)}</span>
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
});

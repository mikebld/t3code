import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/models";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { memo, type MouseEvent as ReactMouseEvent } from "react";

import { cn } from "../../lib/utils";
import { ProjectFavicon } from "../ProjectFavicon";
import { selectLiveAgentThreads, type LiveAgentPriority } from "./SidebarLiveAgentsStrip.logic";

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

export const SidebarLiveAgentsStrip = memo(function SidebarLiveAgentsStrip({
  threads,
  routeThreadKey,
  projectByKey,
  onOpenThread,
  onAltClickThread,
}: {
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
  readonly routeThreadKey: string | null;
  readonly projectByKey: ReadonlyMap<string, EnvironmentProject>;
  readonly onOpenThread: (threadRef: ScopedThreadRef) => void;
  readonly onAltClickThread: (threadRef: ScopedThreadRef) => void;
}) {
  const gt = useGT();
  const entries = selectLiveAgentThreads(threads);
  if (entries.length === 0) return null;

  const hasAttention = entries.some((entry) => entry.priority !== "working");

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

  return (
    <li role="presentation" className="mb-1.5 list-none">
      <div
        data-sidebar-live-agents
        className={cn(
          "overflow-hidden rounded-lg border transition-colors",
          hasAttention
            ? "border-warning/40 bg-warning-surface/40"
            : "border-sidebar-border/80 bg-sidebar-control-surface/40",
        )}
      >
        <div className="flex items-center justify-between gap-1 border-b border-sidebar-border/50 px-2.5 py-1">
          <span className="inline-flex items-center gap-1.5 text-3xs font-medium text-muted-foreground">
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
          </span>
          <span className="text-3xs text-muted-foreground/70">{gt`⌥-click to split`}</span>
        </div>
        <div className="flex flex-col divide-y divide-sidebar-border/40">
          {entries.map((entry) => {
            const ref = scopeThreadRef(entry.thread.environmentId, entry.thread.id);
            const project =
              projectByKey.get(`${entry.thread.environmentId}:${entry.thread.projectId}`) ?? null;
            const style = priorityBadgeStyle(entry.priority);
            const isActive = routeThreadKey === entry.threadKey;
            const handleClick = (event: ReactMouseEvent<HTMLButtonElement>) => {
              if (event.altKey && !event.metaKey && !event.ctrlKey && !event.shiftKey) {
                event.preventDefault();
                onAltClickThread(ref);
                return;
              }
              onOpenThread(ref);
            };
            return (
              <button
                key={entry.threadKey}
                type="button"
                onClick={handleClick}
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
    </li>
  );
});

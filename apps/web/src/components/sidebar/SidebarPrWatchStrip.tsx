import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/models";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { PullRequestRef } from "@t3tools/contracts/pullRequest";
import { useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { ArrowUpRightIcon, ChevronDownIcon, ChevronUpIcon } from "lucide-react";
import { memo, useState } from "react";

import { PullRequestGlyph } from "~/components/pullRequest/pullRequestIcons";

import { cn } from "../../lib/utils";
import { usePullRequestsSupported } from "../../state/environments";
import { useSharedPullRequestSummary } from "../../state/pullRequests";
import { readPullRequestListPreferences } from "../pullRequest/pullRequestListPreferences";
import { ProjectFavicon } from "../ProjectFavicon";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { useThreadIntentPrefetch } from "./useThreadIntentPrefetch";
import {
  classifyPrWatchSeverity,
  selectOpenWatchedPrs,
  type PrWatchSeverity,
  type WatchedPrCandidate,
} from "./SidebarPrWatchStrip.logic";

const MAX_VISIBLE_PRS = 5;

function severityDotClass(severity: PrWatchSeverity): string {
  switch (severity) {
    case "failing":
      return "bg-error";
    case "changes":
      return "bg-warning";
    case "pending":
      return "bg-info animate-pulse";
    case "ready":
      return "bg-success";
    case "open":
      return "bg-muted-foreground/65";
  }
}

function severityTextClass(severity: PrWatchSeverity): string {
  switch (severity) {
    case "failing":
      return "text-error-foreground";
    case "changes":
      return "text-warning-foreground";
    case "pending":
      return "text-info-foreground";
    case "ready":
      return "text-success-foreground";
    case "open":
      return "text-muted-foreground";
  }
}

const PrWatchRow = memo(function PrWatchRow({
  candidate,
  project,
  isActive,
  onOpenThread,
}: {
  readonly candidate: WatchedPrCandidate;
  readonly project: EnvironmentProject | null;
  readonly isActive: boolean;
  readonly onOpenThread: (threadRef: ScopedThreadRef) => void;
}) {
  const gt = useGT();
  const prRef: PullRequestRef = {
    projectId: candidate.thread.projectId,
    host: candidate.link.host,
    repository: candidate.link.repository,
    number: candidate.link.number,
  };
  const liveSummary = useSharedPullRequestSummary(candidate.thread.environmentId, prRef);
  const threadRef = scopeThreadRef(candidate.thread.environmentId, candidate.thread.id);
  const prefetch = useThreadIntentPrefetch(threadRef);

  const state = liveSummary?.state ?? candidate.link.snapshot?.state;
  if (state === "merged" || state === "closed") return null;

  const severity = classifyPrWatchSeverity({
    state,
    isDraft: liveSummary?.isDraft ?? candidate.link.snapshot?.isDraft,
    checksState: liveSummary?.checksState ?? candidate.link.snapshot?.checksState,
    reviewDecision: liveSummary?.reviewDecision ?? candidate.link.snapshot?.reviewDecision,
    mergeability: liveSummary?.mergeability,
  });

  const isDraft = (liveSummary?.isDraft ?? candidate.link.snapshot?.isDraft) === true;
  const statusLabel =
    severity === "failing"
      ? liveSummary?.mergeability === "conflicting"
        ? gt`Conflict`
        : gt`CI failed`
      : severity === "changes"
        ? gt`Changes`
        : severity === "pending"
          ? gt`Checks`
          : severity === "ready"
            ? gt`Ready`
            : isDraft
              ? gt`Draft`
              : gt`Open`;

  const title =
    liveSummary?.title?.trim() ||
    candidate.link.snapshot?.title?.trim() ||
    candidate.thread.title.trim() ||
    `PR #${candidate.link.number}`;

  return (
    <SharedTooltipTrigger
      render={
        <button
          type="button"
          {...prefetch}
          onClick={() => onOpenThread(threadRef)}
          className={cn(
            "flex w-full min-w-0 cursor-pointer items-center gap-1.5 px-2.5 py-1.5 text-left text-2xs transition-colors outline-hidden ring-ring hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset",
            isActive
              ? "bg-sidebar-row-active/60 font-medium text-sidebar-foreground"
              : "text-sidebar-muted-foreground",
          )}
        />
      }
      label={`#${candidate.link.number} · ${title} · ${candidate.link.repository}`}
      side="right"
    >
      {project ? (
        <ProjectFavicon project={project} className="size-3 shrink-0" />
      ) : (
        <PullRequestGlyph.pullRequest className="size-3 shrink-0 text-muted-foreground" />
      )}
      <span className="shrink-0 font-mono text-3xs text-muted-foreground tabular-nums">
        {`#${candidate.link.number}`}
      </span>
      <span className="min-w-0 flex-1 truncate">{title}</span>
      <span
        className={cn(
          "inline-flex shrink-0 items-center gap-1 text-3xs font-medium",
          severityTextClass(severity),
        )}
      >
        <span
          aria-hidden="true"
          className={cn("size-1.5 rounded-full", severityDotClass(severity))}
        />
        <span>{statusLabel}</span>
      </span>
    </SharedTooltipTrigger>
  );
});

export const SidebarPrWatchStrip = memo(function SidebarPrWatchStrip({
  threads,
  routeThreadKey,
  projectByKey,
  onOpenThread,
}: {
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
  readonly routeThreadKey: string | null;
  readonly projectByKey: ReadonlyMap<string, EnvironmentProject>;
  readonly onOpenThread: (threadRef: ScopedThreadRef) => void;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const pullRequestsSupported = usePullRequestsSupported();
  const [expanded, setExpanded] = useState(false);

  if (!pullRequestsSupported) return null;

  const openPrs = selectOpenWatchedPrs(threads);
  if (openPrs.length === 0) return null;

  let failingCount = 0;
  let readyCount = 0;
  for (const item of openPrs) {
    if (item.severity === "failing" || item.severity === "changes") failingCount += 1;
    if (item.severity === "ready") readyCount += 1;
  }

  const shown = openPrs.slice(0, MAX_VISIBLE_PRS);
  const extraCount = Math.max(0, openPrs.length - shown.length);

  return (
    <div className="mt-1.5" data-sidebar-pr-watch>
      <div
        className={cn(
          "overflow-hidden rounded-lg border backdrop-blur-xs transition-colors",
          failingCount > 0
            ? "border-error/35 bg-error-surface/35"
            : "border-sidebar-border/80 bg-sidebar/60",
        )}
      >
        <div className="flex items-center gap-1.5 px-2.5 py-1.5">
          <button
            type="button"
            onClick={() => setExpanded((current) => !current)}
            aria-expanded={expanded}
            className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-left text-2xs font-medium text-sidebar-foreground outline-hidden ring-ring focus-visible:ring-2 focus-visible:ring-inset"
          >
            <PullRequestGlyph.pullRequest
              className={cn(
                "size-3 shrink-0",
                failingCount > 0
                  ? "text-error"
                  : readyCount > 0
                    ? "text-success"
                    : "text-muted-foreground",
              )}
            />
            <span>{gt`Open PRs`}</span>
            <span className="rounded-sm bg-muted/70 px-1 py-px font-mono text-3xs text-muted-foreground tabular-nums">
              {openPrs.length}
            </span>
            {failingCount > 0 ? (
              <span className="rounded-sm bg-error/15 px-1 py-px text-3xs font-medium text-error-foreground tabular-nums">
                {gt`${{ count: failingCount }} alert`}
              </span>
            ) : null}
            {readyCount > 0 ? (
              <span className="rounded-sm bg-success/15 px-1 py-px text-3xs font-medium text-success-foreground tabular-nums">
                {gt`${{ count: readyCount }} ready`}
              </span>
            ) : null}
          </button>

          <SharedTooltipTrigger
            render={
              <button
                type="button"
                aria-label={gt`Open pull requests page`}
                onClick={() =>
                  void navigate({
                    to: "/pull-requests",
                    search: readPullRequestListPreferences(),
                  })
                }
                className="inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-sm text-muted-foreground transition-colors outline-hidden ring-ring hover:bg-sidebar-row-hover hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-inset"
              />
            }
            label={gt`View all pull requests`}
            side="bottom"
          >
            <ArrowUpRightIcon className="size-3" />
          </SharedTooltipTrigger>

          <button
            type="button"
            onClick={() => setExpanded((current) => !current)}
            aria-label={expanded ? gt`Collapse open pull requests` : gt`Expand open pull requests`}
            className="inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-sm text-muted-foreground transition-colors outline-hidden ring-ring hover:bg-sidebar-row-hover hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-inset"
          >
            {expanded ? (
              <ChevronUpIcon className="size-3" />
            ) : (
              <ChevronDownIcon className="size-3" />
            )}
          </button>
        </div>

        {expanded ? (
          <div className="divide-y divide-sidebar-border/35 border-t border-sidebar-border/45">
            {shown.map((candidate) => (
              <PrWatchRow
                key={candidate.prKey}
                candidate={candidate}
                project={
                  projectByKey.get(
                    `${candidate.thread.environmentId}:${candidate.thread.projectId}`,
                  ) ?? null
                }
                isActive={
                  routeThreadKey === `${candidate.thread.environmentId}:${candidate.thread.id}`
                }
                onOpenThread={onOpenThread}
              />
            ))}
            {extraCount > 0 ? (
              <button
                type="button"
                onClick={() =>
                  void navigate({
                    to: "/pull-requests",
                    search: readPullRequestListPreferences(),
                  })
                }
                className="flex w-full cursor-pointer items-center justify-center py-1 text-3xs font-medium text-muted-foreground transition-colors hover:bg-sidebar-row-hover hover:text-sidebar-foreground"
              >
                {gt`+${{ count: extraCount }} more pull requests`}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
});

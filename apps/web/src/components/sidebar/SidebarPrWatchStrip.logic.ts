import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  threadPullRequestKeyOf,
  visibleThreadPullRequests,
} from "@t3tools/client-runtime/thread-pull-requests";
import type {
  PullRequestChecksState,
  PullRequestMergeability,
  PullRequestReviewDecision,
  PullRequestState,
} from "@t3tools/contracts/pullRequest";
import type { ThreadPullRequestLink } from "@t3tools/contracts/threadPullRequest";

export type PrWatchSeverity = "failing" | "changes" | "pending" | "ready" | "open";

const SEVERITY_RANK: Record<PrWatchSeverity, number> = {
  failing: 0,
  changes: 1,
  pending: 2,
  ready: 3,
  open: 4,
};

export interface PrStatusInput {
  readonly state?: PullRequestState | undefined;
  readonly isDraft?: boolean | undefined;
  readonly checksState?: PullRequestChecksState | null | undefined;
  readonly reviewDecision?: PullRequestReviewDecision | null | undefined;
  readonly mergeability?: PullRequestMergeability | undefined;
}

export function classifyPrWatchSeverity(status: PrStatusInput): PrWatchSeverity {
  if (status.checksState === "failing" || status.mergeability === "conflicting") {
    return "failing";
  }
  if (status.reviewDecision === "changes-requested") {
    return "changes";
  }
  if (status.checksState === "pending") {
    return "pending";
  }
  if (status.reviewDecision === "approved" && status.isDraft !== true) {
    return "ready";
  }
  return "open";
}

export interface WatchedPrCandidate {
  readonly prKey: string;
  readonly thread: EnvironmentThreadShell;
  readonly link: ThreadPullRequestLink;
  readonly severity: PrWatchSeverity;
  readonly updatedAtMs: number;
}

function parseTimestampMs(value: string | null | undefined): number {
  if (!value) return 0;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * Collects open linked PRs across active threads, deduplicated by PR identity (keeping the most
 * recently updated thread per PR) and ordered by urgency: failing CI, changes requested, pending,
 * ready to merge, then open.
 */
export function selectOpenWatchedPrs(
  threads: ReadonlyArray<EnvironmentThreadShell>,
): ReadonlyArray<WatchedPrCandidate> {
  const byKey = new Map<string, WatchedPrCandidate>();

  for (const thread of threads) {
    if (thread.archivedAt != null || thread.deletedAt != null) continue;
    const links = visibleThreadPullRequests(thread.pullRequests);
    const threadUpdatedMs = parseTimestampMs(thread.updatedAt ?? thread.createdAt);

    for (const link of links) {
      const state = link.snapshot?.state;
      if (state === "merged" || state === "closed") continue;
      const prKey = `${thread.environmentId}:${threadPullRequestKeyOf(link)}`;
      const severity = classifyPrWatchSeverity({
        state,
        isDraft: link.snapshot?.isDraft,
        checksState: link.snapshot?.checksState,
        reviewDecision: link.snapshot?.reviewDecision,
      });
      const updatedAtMs = Math.max(
        threadUpdatedMs,
        parseTimestampMs(link.snapshot?.updatedAt ?? link.linkedAt),
      );
      const existing = byKey.get(prKey);
      if (
        !existing ||
        SEVERITY_RANK[severity] < SEVERITY_RANK[existing.severity] ||
        (severity === existing.severity && updatedAtMs > existing.updatedAtMs)
      ) {
        byKey.set(prKey, { prKey, thread, link, severity, updatedAtMs });
      }
    }
  }

  return [...byKey.values()].sort((left, right) => {
    const rankDiff = SEVERITY_RANK[left.severity] - SEVERITY_RANK[right.severity];
    if (rankDiff !== 0) return rankDiff;
    return right.updatedAtMs - left.updatedAtMs;
  });
}

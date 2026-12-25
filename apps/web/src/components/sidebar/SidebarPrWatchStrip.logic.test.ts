import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it } from "vite-plus/test";

import { classifyPrWatchSeverity, selectOpenWatchedPrs } from "./SidebarPrWatchStrip.logic";

const ENV = EnvironmentId.make("env-1");

function makePrThread(
  id: string,
  number: number,
  snapshot: Record<string, unknown>,
  updatedAt = "2026-12-17T10:00:00Z",
): EnvironmentThreadShell {
  return {
    id: ThreadId.make(id),
    environmentId: ENV,
    projectId: ProjectId.make("proj-1"),
    title: `PR #${number}`,
    archivedAt: null,
    deletedAt: null,
    updatedAt,
    createdAt: updatedAt,
    pullRequests: [
      {
        host: "github.com",
        repository: "acme/app",
        number,
        url: `https://github.com/acme/app/pull/${number}`,
        linkedAt: updatedAt,
        snapshot,
      },
    ],
  } as unknown as EnvironmentThreadShell;
}

describe("SidebarPrWatchStrip.logic", () => {
  it("classifies PR severity from checks, review decision, and mergeability", () => {
    expect(classifyPrWatchSeverity({ checksState: "failing" })).toBe("failing");
    expect(classifyPrWatchSeverity({ mergeability: "conflicting" })).toBe("failing");
    expect(classifyPrWatchSeverity({ reviewDecision: "changes-requested" })).toBe("changes");
    expect(classifyPrWatchSeverity({ checksState: "pending" })).toBe("pending");
    expect(
      classifyPrWatchSeverity({
        checksState: "passing",
        reviewDecision: "approved",
        isDraft: false,
      }),
    ).toBe("ready");
    expect(classifyPrWatchSeverity({ reviewDecision: "approved", isDraft: true })).toBe("open");
  });

  it("filters out merged/closed PRs, deduplicates, and sorts urgent ones first", () => {
    const tMerged = makePrThread("t1", 10, { state: "merged" });
    const tReady = makePrThread("t2", 11, {
      state: "open",
      checksState: "passing",
      reviewDecision: "approved",
      isDraft: false,
    });
    const tFailing = makePrThread("t3", 12, {
      state: "open",
      checksState: "failing",
    });
    const tChanges = makePrThread("t4", 13, {
      state: "open",
      reviewDecision: "changes-requested",
    });
    const tDupOlder = makePrThread(
      "t5",
      12,
      { state: "open", checksState: "passing" },
      "2026-12-16T10:00:00Z",
    );

    const selected = selectOpenWatchedPrs([tMerged, tReady, tFailing, tChanges, tDupOlder]);
    expect(selected.map((entry) => entry.link.number)).toEqual([12, 13, 11]);
    expect(selected.map((entry) => entry.severity)).toEqual(["failing", "changes", "ready"]);
  });
});

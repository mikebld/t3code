import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it } from "vite-plus/test";

import {
  applySidebarQuickFilters,
  compactMachineChipLabel,
  EMPTY_SIDEBAR_QUICK_FILTERS,
} from "./SidebarQuickFilters.logic";

const ENV_MBP = EnvironmentId.make("env-mbp");
const ENV_WS = EnvironmentId.make("env-ws");

function makeThread(
  id: string,
  environmentId: EnvironmentId,
  overrides: Partial<EnvironmentThreadShell> = {},
): EnvironmentThreadShell {
  return {
    id: ThreadId.make(id),
    environmentId,
    projectId: ProjectId.make("proj-1"),
    title: `Thread ${id}`,
    archivedAt: null,
    deletedAt: null,
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    pullRequests: [],
    latestTurn: null,
    lastVisitedAt: undefined,
    settledOverride: null,
    delegatedFrom: null,
    lineage: { relationshipToParent: null },
    ...overrides,
  } as unknown as EnvironmentThreadShell;
}

describe("SidebarQuickFilters.logic", () => {
  it("filters by machine, needsYou, and open pull requests", () => {
    const tApproval = makeThread("a", ENV_MBP, { hasPendingApprovals: true });
    const tPr = makeThread("b", ENV_WS, {
      pullRequests: [
        {
          host: "github.com",
          repository: "acme/app",
          number: 42,
          url: "https://github.com/acme/app/pull/42",
          snapshot: { state: "open" },
        },
      ] as unknown as EnvironmentThreadShell["pullRequests"],
    });
    const tPlain = makeThread("c", ENV_WS);
    const list = [tApproval, tPr, tPlain];

    expect(applySidebarQuickFilters(list, EMPTY_SIDEBAR_QUICK_FILTERS)).toBe(list);
    expect(
      applySidebarQuickFilters(list, {
        ...EMPTY_SIDEBAR_QUICK_FILTERS,
        needsYou: true,
      }).map((t) => t.id),
    ).toEqual([ThreadId.make("a")]);
    expect(
      applySidebarQuickFilters(list, {
        ...EMPTY_SIDEBAR_QUICK_FILTERS,
        environmentId: ENV_WS,
      }).map((t) => t.id),
    ).toEqual([ThreadId.make("b"), ThreadId.make("c")]);
    expect(
      applySidebarQuickFilters(list, {
        ...EMPTY_SIDEBAR_QUICK_FILTERS,
        hasPr: true,
      }).map((t) => t.id),
    ).toEqual([ThreadId.make("b")]);
  });

  it("excludes settled, snoozed, and delegated threads from needsYou", () => {
    const now = "2026-12-17T12:00:00.000Z";
    const unseenRun = {
      status: "completed",
      completedAt: "2026-12-17T11:30:00.000Z",
    } as EnvironmentThreadShell["latestRun"];
    const settled = makeThread("settled", ENV_MBP, {
      settledOverride: "settled",
      latestRun: unseenRun,
      lastVisitedAt: "2026-12-17T10:00:00.000Z",
    });
    const snoozed = makeThread("snoozed", ENV_MBP, {
      snoozedUntil: "2026-12-17T18:00:00.000Z",
      latestRun: unseenRun,
      lastVisitedAt: "2026-12-17T10:00:00.000Z",
    });
    const delegated = makeThread("delegated", ENV_MBP, {
      lineage: { relationshipToParent: "subagent" } as EnvironmentThreadShell["lineage"],
      latestRun: unseenRun,
      lastVisitedAt: "2026-12-17T10:00:00.000Z",
    });
    const active = makeThread("active", ENV_MBP, {
      settledOverride: null,
      latestRun: unseenRun,
      lastVisitedAt: "2026-12-17T10:00:00.000Z",
    });

    expect(
      applySidebarQuickFilters(
        [settled, snoozed, delegated, active],
        { ...EMPTY_SIDEBAR_QUICK_FILTERS, needsYou: true },
        now,
      ).map((t) => t.id),
    ).toEqual([ThreadId.make("active")]);
  });

  it("compacts long and possessive machine labels cleanly", () => {
    expect(compactMachineChipLabel("Mihai's MBP")).toBe("MBP");
    expect(compactMachineChipLabel("Mihai's MacBook Pro")).toBe("MacBook Pro");
    expect(compactMachineChipLabel("yg-ai-workstation")).toBe("workstation");
  });
});

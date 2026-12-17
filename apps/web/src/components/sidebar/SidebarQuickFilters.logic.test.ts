import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts";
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

  it("compacts long machine labels cleanly", () => {
    expect(compactMachineChipLabel("Mihai's MBP")).toBe("Mihai's MBP");
    expect(compactMachineChipLabel("Mihai's MacBook Pro")).toBe("MacBook Pro");
    expect(compactMachineChipLabel("yg-ai-workstation")).toBe("workstation");
  });
});

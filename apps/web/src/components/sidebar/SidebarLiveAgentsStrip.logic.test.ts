import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { describe, expect, it } from "vite-plus/test";

import { classifyLiveAgentPriority, selectLiveAgentThreads } from "./SidebarLiveAgentsStrip.logic";

function mockThread(
  id: string,
  overrides: Partial<EnvironmentThreadShell> = {},
): EnvironmentThreadShell {
  return {
    environmentId: EnvironmentId.make("env-1"),
    id: ThreadId.make(id),
    projectId: ProjectId.make("proj-1"),
    title: `Thread ${id}`,
    updatedAt: "2026-12-09T10:00:00.000Z",
    archivedAt: null,
    deletedAt: null,
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    pendingSubagentRequest: null,
    pendingGuestMessageCount: 0,
    remoteWorking: false,
    blockedOnThreadWait: false,
    runtime: null,
    ...overrides,
  } as EnvironmentThreadShell;
}

describe("SidebarLiveAgentsStrip.logic", () => {
  it("classifies approval, user input, and running threads and ignores idle or archived ones", () => {
    expect(classifyLiveAgentPriority(mockThread("idle"))).toBeNull();
    expect(
      classifyLiveAgentPriority(
        mockThread("archived", {
          archivedAt: "2026-12-09T10:00:00.000Z",
          hasPendingApprovals: true,
        }),
      ),
    ).toBeNull();
    expect(classifyLiveAgentPriority(mockThread("a", { hasPendingApprovals: true }))).toBe(
      "approval",
    );
    expect(classifyLiveAgentPriority(mockThread("i", { hasPendingUserInput: true }))).toBe("input");
    expect(
      classifyLiveAgentPriority(
        mockThread("w", { runtime: { status: "running" } as EnvironmentThreadShell["runtime"] }),
      ),
    ).toBe("working");
  });

  it("sorts approvals before input before working threads", () => {
    const result = selectLiveAgentThreads([
      mockThread("working", {
        runtime: { status: "running" } as EnvironmentThreadShell["runtime"],
        updatedAt: "2026-12-09T12:00:00.000Z",
      }),
      mockThread("idle"),
      mockThread("input", { hasPendingUserInput: true }),
      mockThread("approval", { hasPendingApprovals: true }),
    ]);

    expect(result.map((entry) => entry.thread.id)).toEqual(["approval", "input", "working"]);
  });
});

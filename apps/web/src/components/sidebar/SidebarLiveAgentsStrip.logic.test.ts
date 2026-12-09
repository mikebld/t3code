import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { describe, expect, it } from "vite-plus/test";

import {
  classifyLiveAgentPriority,
  resolveLiveStripAutoMinimized,
  selectLiveAgentThreads,
} from "./SidebarLiveAgentsStrip.logic";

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

  it("auto-minimizes on scroll with hysteresis and refuses to bounce on short lists", () => {
    // Short list (overflow 80 <= 140) stays expanded to avoid layout bounce.
    expect(
      resolveLiveStripAutoMinimized({
        currentlyMinimized: false,
        scrollTop: 50,
        scrollHeight: 680,
        clientHeight: 600,
      }),
    ).toBe(false);

    // Tall list scrolling past 40px minimizes cleanly.
    expect(
      resolveLiveStripAutoMinimized({
        currentlyMinimized: false,
        scrollTop: 48,
        scrollHeight: 1200,
        clientHeight: 600,
      }),
    ).toBe(true);

    // Once minimized, stays minimized until scrolled back near top (<= 4px).
    expect(
      resolveLiveStripAutoMinimized({
        currentlyMinimized: true,
        scrollTop: 20,
        scrollHeight: 1200,
        clientHeight: 600,
      }),
    ).toBe(true);
    expect(
      resolveLiveStripAutoMinimized({
        currentlyMinimized: true,
        scrollTop: 0,
        scrollHeight: 1200,
        clientHeight: 600,
      }),
    ).toBe(false);
  });
});

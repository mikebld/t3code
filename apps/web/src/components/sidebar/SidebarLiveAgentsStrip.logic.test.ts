import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { describe, expect, it } from "vite-plus/test";

import {
  buildLiveAgentsModel,
  classifyLiveAgentPriority,
  pickNextAttentionTarget,
  resolveLiveStripAutoMinimized,
  selectAttentionQueue,
  selectLiveAgentThreads,
} from "./SidebarLiveAgentsStrip.logic";

function mockThread(
  id: string,
  overrides: Partial<EnvironmentThreadShell> = {},
): EnvironmentThreadShell {
  const threadId = ThreadId.make(id);
  return {
    environmentId: EnvironmentId.make("env-1"),
    id: threadId,
    projectId: ProjectId.make("proj-1"),
    title: `Thread ${id}`,
    updatedAt: "2026-12-09T10:00:00.000Z",
    archivedAt: null,
    deletedAt: null,
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    pendingSubagentRequest: null,
    pendingGuestMessageCount: 0,
    pendingBackgroundTasks: [],
    remoteWorking: false,
    blockedOnThreadWait: false,
    runtime: null,
    lineage: {
      parentThreadId: null,
      relationshipToParent: null,
      rootThreadId: threadId,
    },
    modelSelection: {
      provider: "antigravity",
      instanceId: "antigravity",
      model: "gemini-4-neon",
    },
    delegatedFrom: null,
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

  it("nests running subagent threads under their parent and tracks counts separately", () => {
    const parent = mockThread("parent-1", {
      title: "Announcement text in dark mode",
      runtime: { status: "running" } as EnvironmentThreadShell["runtime"],
      updatedAt: "2026-12-09T11:00:00.000Z",
    });
    const child = mockThread("sub-1", {
      title: "Neon re-check: announcement colour",
      runtime: { status: "running" } as EnvironmentThreadShell["runtime"],
      updatedAt: "2026-12-09T12:00:00.000Z",
      lineage: {
        parentThreadId: parent.id,
        relationshipToParent: "subagent",
        rootThreadId: parent.id,
      },
    });
    const other = mockThread("main-2", {
      title: "Check open web PRs",
      runtime: { status: "running" } as EnvironmentThreadShell["runtime"],
      updatedAt: "2026-12-09T11:30:00.000Z",
    });

    const model = buildLiveAgentsModel([other, parent, child]);

    expect(model.mainThreadCount).toBe(2);
    expect(model.subagentCount).toBe(1);
    expect(model.orphanSubagents).toHaveLength(0);
    expect(model.groups.map((g) => g.parent.id)).toEqual(["parent-1", "main-2"]);
    expect(model.groups[0]!.subagents.map((s) => s.thread?.id)).toEqual(["sub-1"]);
  });

  it("includes an idle parent waiting on a live subagent and elevates group priority on subagent approval", () => {
    const waitingParent = mockThread("parent-wait", {
      title: "Parent waiting",
      blockedOnThreadWait: true,
      runtime: { status: "running" } as EnvironmentThreadShell["runtime"],
    });
    const approvalSubagent = mockThread("sub-approval", {
      title: "Needs approval",
      hasPendingApprovals: true,
      lineage: {
        parentThreadId: waitingParent.id,
        relationshipToParent: "subagent",
        rootThreadId: waitingParent.id,
      },
    });
    const workingMain = mockThread("main-working", {
      runtime: { status: "running" } as EnvironmentThreadShell["runtime"],
    });

    const model = buildLiveAgentsModel([workingMain, waitingParent, approvalSubagent]);

    expect(model.mainThreadCount).toBe(2);
    expect(model.subagentCount).toBe(1);
    expect(model.attentionCount).toBe(1);
    expect(model.subagentAttentionCount).toBe(1);
    expect(model.groups[0]!.parent.id).toBe("parent-wait");
    expect(model.groups[0]!.parentPriority).toBeNull();
    expect(model.groups[0]!.groupPriority).toBe("approval");
  });

  it("surfaces inline background subagent tasks without duplicating child threads and tracks remote orphans", () => {
    const parent = mockThread("parent-tasks", {
      title: "Host thread",
      runtime: { status: "running" } as EnvironmentThreadShell["runtime"],
      pendingBackgroundTasks: [
        {
          taskId: "bg-1",
          kind: "subagent",
          description: "Inspect schema",
        },
        {
          taskId: "bg-2",
          kind: "subagent",
          description: "Linked child",
          childThreadId: ThreadId.make("child-live"),
        },
      ],
    });
    const liveChild = mockThread("child-live", {
      title: "Linked child thread",
      runtime: { status: "running" } as EnvironmentThreadShell["runtime"],
      lineage: {
        parentThreadId: parent.id,
        relationshipToParent: "subagent",
        rootThreadId: parent.id,
      },
    });
    const remoteOrphan = mockThread("remote-sub", {
      title: "Remote delegated review",
      runtime: { status: "running" } as EnvironmentThreadShell["runtime"],
      delegatedFrom: {
        environmentId: EnvironmentId.make("env-remote"),
        threadId: ThreadId.make("remote-parent"),
        title: "Remote parent",
      },
    });

    const model = buildLiveAgentsModel([parent, liveChild, remoteOrphan]);

    expect(model.mainThreadCount).toBe(1);
    expect(model.subagentCount).toBe(3);
    expect(model.groups[0]!.subagents).toHaveLength(2);
    expect(model.groups[0]!.subagents.map((item) => item.kind).toSorted()).toEqual([
      "task",
      "thread",
    ]);
    expect(model.orphanSubagents).toHaveLength(1);
    expect(model.orphanSubagents[0]!.parentTitle).toBe("Remote parent");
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

  it("orders attention queue by approval, input, then unseen finished and cycles cleanly", () => {
    const unseen = mockThread("unseen-1", {
      lastVisitedAt: "2026-12-09T09:00:00.000Z",
      latestRun: {
        status: "completed",
        completedAt: "2026-12-09T10:30:00.000Z",
      } as EnvironmentThreadShell["latestRun"],
    });
    const input = mockThread("input-1", { hasPendingUserInput: true });
    const approval = mockThread("approval-1", { hasPendingApprovals: true });
    const settledUnseen = mockThread("settled-1", {
      settledOverride: "settled",
      lastVisitedAt: "2026-12-09T09:00:00.000Z",
      latestRun: {
        status: "completed",
        completedAt: "2026-12-09T10:30:00.000Z",
      } as EnvironmentThreadShell["latestRun"],
    });
    const idle = mockThread("idle-1");

    const queue = selectAttentionQueue([idle, settledUnseen, unseen, input, approval]);
    expect(queue.map((entry) => [entry.thread.id, entry.kind])).toEqual([
      ["approval-1", "approval"],
      ["input-1", "input"],
      ["unseen-1", "unseen"],
    ]);

    expect(pickNextAttentionTarget(queue, null)?.thread.id).toBe("approval-1");
    expect(pickNextAttentionTarget(queue, queue[0]!.threadKey)?.thread.id).toBe("input-1");
    expect(pickNextAttentionTarget(queue, queue[2]!.threadKey)?.thread.id).toBe("approval-1");
  });
});

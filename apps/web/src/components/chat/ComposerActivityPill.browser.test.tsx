import { EnvironmentId, RunId, RuntimeRequestId } from "@t3tools/contracts/baseSchemas";
import type { ComponentProps } from "react";
import { describe, expect, it, vi } from "vite-plus/test";

import "~/index.css";
import { render } from "../../../test/render";
import { ComposerActivityPill, type ComposerActivityPillProps } from "./ComposerActivityPill";

const environmentId = EnvironmentId.make("env-pill");
const runId = RunId.make("run-pill");

const idle: ComposerActivityPillProps = {
  environmentId,
  agents: null,
  runId,
  approval: null,
  attention: null,
  work: null,
  startup: null,
  working: false,
  compacting: false,
  startedAt: null,
  completedAt: null,
  threadRef: null,
  workspaceRoot: undefined,
  checkpoints: [],
  onAgents: () => {},
  onChanges: undefined,
  scroll: null,
};

const checkpoints = [
  {
    runId,
    checkpointTurnCount: 1,
    checkpointRef: "ref",
    status: "ready",
    files: [{ path: "src/app.ts", kind: "modified", additions: 22, deletions: 4 }],
    assistantMessageId: null,
  },
] as unknown as ComposerActivityPillProps["checkpoints"];

function pill(props: Partial<ComposerActivityPillProps>) {
  return (
    <div className="relative mt-96 h-20 w-[600px]" data-chat-composer-stack="true">
      <ComposerActivityPill {...idle} {...props} />
    </div>
  );
}

const STARTED_AT = "2026-01-01T00:00:00.000Z";

describe("ComposerActivityPill", () => {
  it("shows nothing while the thread is idle, even with an old result", async () => {
    await using screen = await render(pill({ completedAt: STARTED_AT, checkpoints }));
    expect(screen.container.querySelector('[data-activity="frame"]')?.hasAttribute("inert")).toBe(
      true,
    );
  });

  it("says what the thread is doing and for how long", async () => {
    await using screen = await render(pill({ working: true, startedAt: STARTED_AT }));
    await expect.element(screen.getByText("Working", { exact: true })).toBeVisible();
    await expect.element(screen.getByText(/^\d+[dhms]/)).toBeVisible();
  });

  it("reports the changes of a turn it watched finish, and opens them", async () => {
    const onChanges = vi.fn();
    await using screen = await render(pill({ working: true, startedAt: STARTED_AT }));
    await screen.rerender(pill({ completedAt: STARTED_AT, checkpoints, onChanges }));
    await screen.getByRole("button", { name: /1 file changed/ }).click();
    await screen.getByRole("button", { name: /src\/app\.ts/ }).click();
    expect(onChanges).toHaveBeenCalledOnce();
  });

  it("holds an approval open and sends the answer", async () => {
    const onRespondToApproval = vi.fn(() => Promise.resolve());
    const requestId = RuntimeRequestId.make("approval-pill");
    const approval = {
      approval: {
        requestId,
        requestKind: "command",
        detail: "npm run db:reset",
        responseCapability: "live",
        createdAt: "2026-01-01T00:00:00Z",
      },
      respondingRequestIds: [],
      canOperateThread: true,
      onRespondToApproval,
      activeThreadEnvironmentId: environmentId,
    } as unknown as ComponentProps<typeof ComposerActivityPill>["approval"];
    await using screen = await render(pill({ working: true, startedAt: STARTED_AT, approval }));

    await expect.element(screen.getByText("npm run db:reset")).toBeVisible();
    // The card's own title stays hidden; the pill's face says it once.
    expect(
      screen
        .getByText("Command approval")
        .elements()
        .filter((element) => element.checkVisibility()),
    ).toHaveLength(1);
    document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    await screen.getByRole("button", { name: "Approve" }).click();
    expect(onRespondToApproval).toHaveBeenCalledWith(requestId, "accept");
  });

  it("scrolls to the end from the pill and from beside a status", async () => {
    const onClick = vi.fn();
    const scroll = { summary: "2 queued", onClick };
    await using screen = await render(pill({ scroll }));
    await screen.getByRole("button", { name: "Scroll to end · 2 queued" }).click();
    await screen.rerender(pill({ scroll, working: true, startedAt: STARTED_AT }));
    await expect.element(screen.getByText("Working", { exact: true })).toBeVisible();
    await screen.getByRole("button", { name: "Scroll to end · 2 queued" }).click();
    expect(onClick).toHaveBeenCalledTimes(2);
  });
});

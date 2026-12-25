import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { useState } from "react";
import { expect, it } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { render } from "../../test/render";
import { SplitBroadcastBar } from "./SplitBroadcastBar";

const environmentId = EnvironmentId.make("env-split");
const panes = ["one", "two"].map((id) => ({ environmentId, threadId: ThreadId.make(id) }));

function Workspace() {
  const [open, setOpen] = useState(false);
  return (
    <main className="relative h-96">
      <button type="button" onClick={() => setOpen(true)}>
        Broadcast
      </button>
      <SplitBroadcastBar panes={panes} open={open} onOpenChange={setOpen} />
    </main>
  );
}

it("leaves the pane headers uncovered until a header button opens it", async () => {
  await using screen = await render(<Workspace />);
  expect(screen.container.querySelectorAll("button")).toHaveLength(1);

  await page.getByRole("button", { name: "Broadcast" }).click();
  await expect.element(page.getByRole("textbox")).toHaveFocus();
  await userEvent.keyboard("{Escape}");
  await expect.element(page.getByRole("textbox")).not.toBeInTheDocument();
});

it("keeps an unsent prompt while it is closed", async () => {
  await using _screen = await render(<Workspace />);
  const trigger = page.getByRole("button", { name: "Broadcast", exact: true });
  await trigger.click();
  await userEvent.keyboard("run the tests{Escape}");
  await trigger.click();
  await expect.element(page.getByRole("textbox")).toHaveValue("run the tests");
});

import { WS_METHODS } from "@t3tools/contracts/rpc";
import type * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import type { CSSProperties } from "react";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import {
  CLAUDE_PROVIDER,
  CODEX_PROVIDER,
  answerRpc,
  installFakeEnvironment,
  type FakeDriver,
} from "../../../test/fakeEnvironment";
import { openApp } from "../../../test/openApp";
import { render, stubGlobal } from "../../../test/render";
import { Sidebar, SidebarProvider } from "../ui/sidebar";
import { setAgentOutputMeterOpen } from "./agentOutputMeterStore";
import { SidebarChromeHeader } from "./SidebarChrome";

// oxlint-disable-next-line t3code/no-mock-soup-in-tests -- the socket is the only fake layer, as in the other whole-app tests
vi.mock(
  "../../../../../packages/client-runtime/src/connection/driver.ts",
  async (importOriginal) => {
    const [actual, { fakeDriver }, Layer] = await Promise.all([
      importOriginal<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
      import("../../../test/fakeEnvironment"),
      import("effect/Layer"),
    ]);
    return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
  },
);

const usageLimits = {
  checkedAt: "2026-03-17T19:12:28.000Z",
  windows: [
    { id: "five_hour", kind: "session", label: "Session", usedPercent: 40 },
    { id: "seven_day", kind: "weekly", label: "Weekly", usedPercent: 25 },
  ],
};

it("stacks the limit rings in the agent output block and refreshes them while it is hidden", async () => {
  await page.viewport(1280, 800);
  const providers = [CLAUDE_PROVIDER, CODEX_PROVIDER].map((provider) => ({
    ...provider,
    usageLimits,
  }));
  using _environment = installFakeEnvironment([], { providers });
  const refresh = vi.fn(() => Effect.succeed({ providers }));
  using _refreshRpc = answerRpc(WS_METHODS.serverRefreshProviders, refresh);
  setAgentOutputMeterOpen(false);
  await using _app = await openApp("/");

  const showBlock = page.getByRole("button", { name: "Show agent output meter" });
  await expect.element(showBlock).toBeVisible();
  await vi.waitFor(() => expect(refresh).toHaveBeenCalled());
  expect(document.querySelector("[data-sidebar-provider-limits]")).toBeNull();

  await userEvent.click(showBlock);
  const block = page.getByRole("region", { name: "Agent output" });
  const blockRings = block.getByRole("button", { name: /60%.*75%/ });
  await expect.element(blockRings).toHaveLength(2);
  const [first, second] = blockRings.elements().map((ring) => ring.getBoundingClientRect());
  expect(second!.left).toBe(first!.left);
  expect(second!.top).toBeGreaterThanOrEqual(first!.bottom);

  await userEvent.click(block.getByRole("tab", { name: "7d" }));
  await expect.element(blockRings).toHaveLength(2);
});

it.each(["257px", "288px", "400px"])(
  "keeps the clock at the right edge of a %s header, clear of the T3 Code name",
  async (width) => {
    await page.viewport(1280, 800);
    using _fetch = stubGlobal("fetch", async () =>
      Response.json({
        latitude: 44.4,
        longitude: 26.1,
        city: "Bucharest",
        current: { weather_code: 0, is_day: 0, temperature_2m: 4 },
      }),
    );
    await using screen = await render(
      <SidebarProvider
        style={{ "--sidebar-width": width, "--workspace-controls-left": "90px" } as CSSProperties}
      >
        <Sidebar>
          <SidebarChromeHeader isElectron />
        </Sidebar>
      </SidebarProvider>,
    );
    const clock = screen.getByRole("button", { name: /\d\d:\d\d/ });
    await expect.element(clock).toBeVisible();
    const clockBox = clock.element().getBoundingClientRect();
    const brand = screen.getByRole("link", { name: "T3 Code home" }).element();
    expect(brand.getBoundingClientRect().right).toBeLessThanOrEqual(clockBox.left);
    const sidebar = clock.element().closest('[data-sidebar="sidebar"]')!.getBoundingClientRect();
    expect(sidebar.right - clockBox.right).toBeLessThanOrEqual(16);
  },
);

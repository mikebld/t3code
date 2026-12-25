import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerProvider } from "@t3tools/contracts/server";
import { describe, expect, it } from "vite-plus/test";

import { tightestLimit } from "./modelLimits.logic";

const instanceId = ProviderInstanceId.make("claudeAgent");
const now = Date.parse("2026-01-01T00:00:00Z");
const providers = [
  {
    instanceId,
    driver: "claudeAgent",
    auth: { status: "authenticated" },
    models: [],
    usageLimits: {
      checkedAt: "2026-01-01T00:00:00Z",
      windows: [
        {
          id: "session",
          kind: "session",
          label: "Session",
          usedPercent: 40,
          resetsAt: "2026-01-01T02:00:00Z",
        },
        {
          id: "weekly-large",
          kind: "weekly",
          label: "Weekly large",
          usedPercent: 85,
          modelIds: ["large"],
        },
      ],
    },
  },
] as unknown as readonly ServerProvider[];

const read = (model: string, showUsed = false) =>
  tightestLimit({ instanceId, model, providers, sources: [], now, showUsed });

describe("tightestLimit", () => {
  it("skips a limit that binds only another model", () => {
    expect(read("small")).toMatchObject({ window: { label: "Session" }, left: 60, displayed: 60 });
  });

  it("picks the lowest limit that binds the model", () => {
    expect(read("large")).toMatchObject({ window: { label: "Weekly large" }, left: 15 });
    expect(read("large", true)).toMatchObject({ displayed: 85 });
  });

  it("reads nothing for an unknown account", () => {
    expect(
      tightestLimit({
        instanceId: ProviderInstanceId.make("other"),
        model: "small",
        providers,
        sources: [],
        now,
        showUsed: false,
      }),
    ).toBeNull();
  });

  it.each([
    ["cursor", "claude-opus", 90],
    ["cursor", "auto", 0],
    ["opencode", "anthropic/claude-opus", 70],
    ["opencode", "opencode-go/kimi", 20],
  ])("reads %s's own rules for %s", (driver, model, left) => {
    const windows = {
      cursor: [
        { id: "totalPercentUsed", label: "Total", kind: "monthly", usedPercent: 100 },
        { id: "autoPercentUsed", label: "Auto", kind: "monthly", usedPercent: 100 },
        { id: "apiPercentUsed", label: "API", kind: "monthly", usedPercent: 10 },
      ],
      opencode: [
        { id: "go_weekly", label: "Go", kind: "weekly", usedPercent: 80 },
        { id: "zen", label: "Zen", kind: "monthly", usedPercent: 30 },
      ],
    }[driver];
    const account = {
      ...providers[0],
      driver,
      usageLimits: { checkedAt: "2026-01-01T00:00:00Z", windows },
    } as unknown as ServerProvider;
    expect(
      tightestLimit({
        instanceId,
        model,
        providers: [account],
        sources: [],
        now,
        showUsed: false,
      })?.left,
    ).toBe(left);
  });
});

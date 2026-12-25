import { ThreadId } from "@t3tools/contracts/baseSchemas";
import { CALM_HOST_PRESSURE, type HostPressure } from "@t3tools/contracts/resourceTelemetry";
import { describe, expect, it } from "vite-plus/test";

import {
  selectTopHostPressureCulprit,
  summarizeSingleMachinePressure,
} from "./SidebarHostPressureWarning.logic";

function pressureWith(overrides: Partial<HostPressure>): HostPressure {
  return {
    ...CALM_HOST_PRESSURE,
    ...overrides,
  };
}

describe("summarizeSingleMachinePressure", () => {
  it("uses the single kind icon and top culprit for cpu pressure", () => {
    const culprit = {
      threadId: ThreadId.make("t-1"),
      agent: "codex",
      memoryBytes: 2_000_000_000,
      cpuCores: 3,
    };
    const summary = summarizeSingleMachinePressure(
      ["cpu"],
      pressureWith({ cpu: "severe", heaviestAgents: [culprit] }),
    );

    expect(summary).toEqual({
      iconKind: "cpu",
      visibleBadgeKinds: ["cpu"],
      overflowBadgeCount: 0,
      topCulprit: culprit,
      rankedBy: "cpu",
    });
  });

  it("caps inline badges at two and uses mixed icon for multiple severe kinds", () => {
    const summary = summarizeSingleMachinePressure(
      ["memory", "disk", "cpu"],
      pressureWith({ memory: "severe", disk: "severe", cpu: "severe" }),
    );

    expect(summary.iconKind).toBe("mixed");
    expect(summary.visibleBadgeKinds).toEqual(["memory", "disk"]);
    expect(summary.overflowBadgeCount).toBe(1);
    expect(summary.rankedBy).toBe("memory");
  });

  it("omits agent culprits for pure disk pressure when memory and cpu are calm", () => {
    const culprit = {
      threadId: ThreadId.make("t-2"),
      agent: "claude",
      memoryBytes: 1_000_000_000,
      cpuCores: 1,
    };
    expect(
      selectTopHostPressureCulprit(
        ["disk"],
        pressureWith({ disk: "severe", diskFreeBytes: 4_000_000_000, heaviestAgents: [culprit] }),
      ),
    ).toBeNull();
  });

  it("retains agent culprits for io pressure when cpu is also elevated", () => {
    const culprit = {
      threadId: ThreadId.make("t-3"),
      agent: "codex",
      memoryBytes: 1_500_000_000,
      cpuCores: 2,
    };
    expect(
      selectTopHostPressureCulprit(
        ["io"],
        pressureWith({ io: "severe", cpu: "elevated", heaviestAgents: [culprit] }),
      ),
    ).toEqual(culprit);
  });
});

import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import {
  CALM_HOST_PRESSURE,
  type HostPressure,
  type ResourceTelemetryProcess,
} from "@t3tools/contracts/resourceTelemetry";
import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";

import {
  buildCpuSparklineGeometry,
  describeActivePressures,
  pickDefaultMachineId,
  selectTopProcesses,
} from "./SidebarMachineVitalsButton.logic";

const ENV_A = EnvironmentId.make("env-a");
const ENV_B = EnvironmentId.make("env-b");

function makeProcess(
  pid: number,
  name: string,
  cpuPercent: number,
  residentBytes: number,
  category: ResourceTelemetryProcess["category"] = "provider-root",
): ResourceTelemetryProcess {
  const now = DateTime.makeUnsafe(0);
  return {
    identity: { pid, startTimeMs: 1 },
    ppid: 1,
    childPids: [],
    depth: 0,
    name,
    command: `/usr/bin/${name}`,
    status: "running",
    category,
    cpuPercent,
    cpuTimeMs: 100,
    residentBytes,
    peakResidentBytes: residentBytes,
    virtualBytes: residentBytes,
    ioReadBytes: 0,
    ioWriteBytes: 0,
    ioReadBytesPerSecond: 0,
    ioWriteBytesPerSecond: 0,
    ioSemantics: "unavailable",
    runTimeMs: 1000,
    firstSeenAt: now,
    lastSeenAt: now,
  };
}

describe("SidebarMachineVitalsButton.logic", () => {
  it("picks the most pressured machine first, then the one with more live agents", () => {
    const elevated: HostPressure = { ...CALM_HOST_PRESSURE, cpu: "elevated" };
    const severe: HostPressure = { ...CALM_HOST_PRESSURE, memory: "severe" };

    expect(
      pickDefaultMachineId([
        { environmentId: ENV_A, pressure: elevated, liveCount: 4 },
        { environmentId: ENV_B, pressure: severe, liveCount: 0 },
      ]),
    ).toBe(ENV_B);

    expect(
      pickDefaultMachineId([
        { environmentId: ENV_A, pressure: CALM_HOST_PRESSURE, liveCount: 1 },
        { environmentId: ENV_B, pressure: CALM_HOST_PRESSURE, liveCount: 3 },
      ]),
    ).toBe(ENV_B);
  });

  it("orders active pressures with severe causes ahead of elevated causes", () => {
    const pressure: HostPressure = {
      ...CALM_HOST_PRESSURE,
      cpu: "elevated",
      disk: "severe",
      io: "elevated",
    };

    expect(describeActivePressures(pressure)).toEqual([
      { kind: "disk", level: "severe" },
      { kind: "cpu", level: "elevated" },
      { kind: "io", level: "elevated" },
    ]);
  });

  it("ranks active CPU processes ahead of idle ones and breaks idle ties by RAM", () => {
    const top = selectTopProcesses(
      [
        makeProcess(1, "electron", 0.4, 900_000_000, "electron-renderer"),
        makeProcess(2, "codex", 42.5, 300_000_000, "provider-root"),
        makeProcess(3, "claude", 18.2, 450_000_000, "provider-root"),
        makeProcess(4, "node", 0.2, 120_000_000, "server"),
        makeProcess(5, "zsh", 0.1, 40_000_000, "terminal-root"),
      ],
      3,
    );

    expect(top.map((item) => item.name)).toEqual(["codex", "claude", "electron"]);
  });

  it("builds smooth SVG line and area paths for CPU history buckets", () => {
    const geometry = buildCpuSparklineGeometry(
      [
        { avgCpuPercent: 10, maxCpuPercent: 15 },
        { avgCpuPercent: 40, maxCpuPercent: 65 },
        { avgCpuPercent: 25, maxCpuPercent: 30 },
      ],
      120,
      36,
    );

    expect(geometry).not.toBeNull();
    expect(geometry!.peakCpuPercent).toBe(65);
    expect(geometry!.latestCpuPercent).toBe(25);
    expect(geometry!.linePath).toContain("M 0.0");
    expect(geometry!.linePath).toContain("C ");
    expect(geometry!.areaPath.endsWith("L 0 36.0 Z")).toBe(true);
  });
});

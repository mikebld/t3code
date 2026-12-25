import {
  type HostPressure,
  type HostPressureAgent,
  type HostPressureKind,
  hostPressureRanking,
} from "@t3tools/contracts/resourceTelemetry";

export type HostPressureIconKind = HostPressureKind | "mixed";

export interface SingleMachinePressureSummary {
  readonly iconKind: HostPressureIconKind;
  readonly visibleBadgeKinds: ReadonlyArray<HostPressureKind>;
  readonly overflowBadgeCount: number;
  readonly topCulprit: HostPressureAgent | null;
  readonly rankedBy: "memory" | "cpu";
}

const MAX_INLINE_BADGES = 2;

export function selectTopHostPressureCulprit(
  kinds: ReadonlyArray<HostPressureKind>,
  pressure: HostPressure,
): HostPressureAgent | null {
  if (pressure.heaviestAgents.length === 0) {
    return null;
  }
  const hasAgentRankedKind = kinds.includes("memory") || kinds.includes("cpu");
  if (!hasAgentRankedKind && pressure.memory === "none" && pressure.cpu === "none") {
    return null;
  }
  return pressure.heaviestAgents[0] ?? null;
}

export function summarizeSingleMachinePressure(
  kinds: ReadonlyArray<HostPressureKind>,
  pressure: HostPressure,
): SingleMachinePressureSummary {
  const uniqueKinds = [...new Set(kinds)];
  const iconKind: HostPressureIconKind = uniqueKinds.length === 1 ? uniqueKinds[0]! : "mixed";
  const visibleBadgeKinds = uniqueKinds.slice(0, MAX_INLINE_BADGES);
  const overflowBadgeCount = Math.max(0, uniqueKinds.length - visibleBadgeKinds.length);
  const rankedBy = hostPressureRanking(pressure);
  const topCulprit = selectTopHostPressureCulprit(uniqueKinds, pressure);

  return {
    iconKind,
    visibleBadgeKinds,
    overflowBadgeCount,
    topCulprit,
    rankedBy,
  };
}

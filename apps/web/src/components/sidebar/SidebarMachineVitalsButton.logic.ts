import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import {
  type HostPressure,
  type HostPressureKind,
  type HostPressureLevel,
  type ResourceTelemetryHistoryBucket,
  type ResourceTelemetryProcess,
  worstHostPressureLevel,
} from "@t3tools/contracts/resourceTelemetry";

const PRESSURE_RANK: Record<HostPressureLevel, number> = {
  none: 0,
  elevated: 1,
  severe: 2,
};

export interface ConnectedMachineSummary {
  readonly environmentId: EnvironmentId;
  readonly pressure: HostPressure | undefined;
  readonly liveCount: number;
}

/** Pick the machine most worth inspecting first: highest pressure, then most live agents, then first. */
export function pickDefaultMachineId(
  machines: ReadonlyArray<ConnectedMachineSummary>,
): EnvironmentId | null {
  if (machines.length === 0) return null;
  let best = machines[0]!;
  let bestRank = best.pressure ? PRESSURE_RANK[worstHostPressureLevel(best.pressure)] : 0;

  for (let index = 1; index < machines.length; index += 1) {
    const candidate = machines[index]!;
    const rank = candidate.pressure ? PRESSURE_RANK[worstHostPressureLevel(candidate.pressure)] : 0;
    if (rank > bestRank || (rank === bestRank && candidate.liveCount > best.liveCount)) {
      best = candidate;
      bestRank = rank;
    }
  }
  return best.environmentId;
}

export interface ActivePressureTag {
  readonly kind: HostPressureKind;
  readonly level: Exclude<HostPressureLevel, "none">;
}

const PRESSURE_ORDER: ReadonlyArray<HostPressureKind> = ["memory", "disk", "cpu", "io"];

export function describeActivePressures(
  pressure: HostPressure | undefined,
): ReadonlyArray<ActivePressureTag> {
  if (!pressure) return [];
  const tags: ActivePressureTag[] = [];
  for (const kind of PRESSURE_ORDER) {
    const level = pressure[kind];
    if (level !== "none") {
      tags.push({ kind, level });
    }
  }
  tags.sort((left, right) => PRESSURE_RANK[right.level] - PRESSURE_RANK[left.level]);
  return tags;
}

export function formatShortProcessName(
  process: Pick<ResourceTelemetryProcess, "name" | "command">,
): string {
  const trimmed = process.name.trim();
  if (trimmed.length > 0) return trimmed;
  const firstToken = process.command.trim().split(/\s+/)[0] ?? process.command;
  const unquoted = firstToken.replace(/^['"]|['"]$/g, "");
  return unquoted.split(/[\\/]/).findLast((segment) => segment.length > 0) ?? unquoted;
}

export interface TopProcessEntry {
  readonly pid: number;
  readonly name: string;
  readonly category: ResourceTelemetryProcess["category"];
  readonly cpuPercent: number;
  readonly residentBytes: number;
}

/** Rank live T3/agent processes by CPU first (when active >= 1%) and resident memory second. */
export function selectTopProcesses(
  processes: ReadonlyArray<ResourceTelemetryProcess>,
  limit = 4,
): ReadonlyArray<TopProcessEntry> {
  if (processes.length === 0 || limit <= 0) return [];
  const sorted = [...processes].sort((left, right) => {
    const leftActiveCpu = left.cpuPercent >= 1 ? left.cpuPercent : 0;
    const rightActiveCpu = right.cpuPercent >= 1 ? right.cpuPercent : 0;
    if (rightActiveCpu !== leftActiveCpu) return rightActiveCpu - leftActiveCpu;
    if (right.residentBytes !== left.residentBytes) return right.residentBytes - left.residentBytes;
    return right.cpuPercent - left.cpuPercent;
  });

  return sorted.slice(0, limit).map((proc) => ({
    pid: proc.identity.pid,
    name: formatShortProcessName(proc),
    category: proc.category,
    cpuPercent: proc.cpuPercent,
    residentBytes: proc.residentBytes,
  }));
}

export interface SparklineGeometry {
  readonly linePath: string;
  readonly areaPath: string;
  readonly peakCpuPercent: number;
  readonly latestCpuPercent: number;
  readonly lastPointX: number;
  readonly lastPointY: number;
}

export function buildCpuSparklineGeometry(
  buckets: ReadonlyArray<Pick<ResourceTelemetryHistoryBucket, "avgCpuPercent" | "maxCpuPercent">>,
  width: number,
  height: number,
): SparklineGeometry | null {
  if (buckets.length < 2 || width <= 0 || height <= 0) return null;
  const values = buckets.map((bucket) => Math.max(0, bucket.avgCpuPercent));
  const peakCpuPercent = buckets.reduce(
    (max, bucket) => Math.max(max, bucket.maxCpuPercent, bucket.avgCpuPercent),
    0,
  );
  const scaleMax = Math.max(25, peakCpuPercent * 1.15);
  const padTop = 3;
  const padBottom = 2;
  const usableHeight = Math.max(1, height - padTop - padBottom);
  const stepX = width / (values.length - 1);

  const points = values.map((value, index) => {
    const x = index * stepX;
    const normalized = Math.max(0, Math.min(1, value / scaleMax));
    const y = padTop + usableHeight * (1 - normalized);
    return { x, y };
  });

  let linePath = `M ${points[0]!.x.toFixed(1)} ${points[0]!.y.toFixed(1)}`;
  for (let index = 1; index < points.length; index += 1) {
    const prev = points[index - 1]!;
    const curr = points[index]!;
    const midX = ((prev.x + curr.x) / 2).toFixed(1);
    linePath += ` C ${midX} ${prev.y.toFixed(1)}, ${midX} ${curr.y.toFixed(1)}, ${curr.x.toFixed(1)} ${curr.y.toFixed(1)}`;
  }

  const last = points[points.length - 1]!;
  const areaPath = `${linePath} L ${last.x.toFixed(1)} ${height.toFixed(1)} L 0 ${height.toFixed(1)} Z`;

  return {
    linePath,
    areaPath,
    peakCpuPercent,
    latestCpuPercent: values[values.length - 1] ?? 0,
    lastPointX: last.x,
    lastPointY: last.y,
  };
}

import { useAtomValue } from "@effect/atom-react";
import { summarizeHostStorage } from "@t3tools/client-runtime/host-storage";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { EnvironmentMachineKind } from "@t3tools/contracts/environment";
import {
  type HostPressureKind,
  type HostPressureLevel,
  type ResourceTelemetryProcessCategory,
  worstHostPressureLevel,
} from "@t3tools/contracts/resourceTelemetry";
import { useNavigate } from "@tanstack/react-router";
import * as Option from "effect/Option";
import { useGT } from "gt-react";
import {
  ActivityIcon,
  ArrowUpRightIcon,
  BatteryIcon,
  CpuIcon,
  FlameIcon,
  HardDriveIcon,
  ThermometerIcon,
  ZapIcon,
} from "lucide-react";
import { memo, useId, useState } from "react";

import { formatBytes } from "../../lib/formatBytes";
import {
  useResourceTelemetry,
  useResourceTelemetryHistory,
} from "../../lib/resourceTelemetryState";
import { cn } from "../../lib/utils";
import { useQuietThreadShells, useServerConfigs } from "../../state/entities";
import {
  environmentHostPressureAtom,
  environmentPresentations,
  environmentSummaries,
} from "../../state/presentation";
import { serverEnvironment } from "../../state/server";
import { buildThreadRouteParams } from "../../threadRoutes";
import { EnvironmentMachineIcon } from "../EnvironmentMachineIcon";
import { Popover, PopoverPopup, PopoverTitle, PopoverTrigger } from "../ui/popover";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { SidebarMenuButton, SidebarMenuItem } from "../ui/sidebar";
import { classifyLiveAgentPriority } from "./SidebarLiveAgentsStrip.logic";
import {
  buildCpuSparklineGeometry,
  describeActivePressures,
  pickDefaultMachineId,
  selectTopProcesses,
} from "./SidebarMachineVitalsButton.logic";

const HISTORY_WINDOW_INPUT = {
  windowMs: 5 * 60_000,
  bucketMs: 15_000,
} as const;

const RING_SIZE = 56;
const RING_STROKE = 4.5;
const RING_RADIUS = (RING_SIZE - RING_STROKE) / 2;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

const SPARKLINE_WIDTH = 288;
const SPARKLINE_HEIGHT = 40;

type RingAccent = "cpu" | "memory" | "disk";

function ringStrokeColor(
  accent: RingAccent,
  level: HostPressureLevel | undefined,
  percent: number | null,
): string {
  if (level === "severe" || (percent !== null && percent >= 90)) return "var(--color-error)";
  if (level === "elevated" || (percent !== null && percent >= 75)) return "var(--color-warning)";
  if (accent === "cpu") return "var(--color-info)";
  if (accent === "memory") return "var(--color-primary)";
  return "var(--color-success)";
}

function pressureDotClass(level: HostPressureLevel): string {
  if (level === "severe") return "bg-error";
  if (level === "elevated") return "bg-warning";
  return "bg-success";
}

function categoryDotClass(category: ResourceTelemetryProcessCategory): string {
  if (category === "provider-root") return "bg-success";
  if (category === "server" || category === "server-child") return "bg-primary";
  if (category.startsWith("electron-")) return "bg-info";
  if (category === "terminal-root") return "bg-warning";
  return "bg-muted-foreground/60";
}

function formatCpuValue(value: number): string {
  if (!Number.isFinite(value) || value < 0.05) return "0%";
  if (value >= 100) return `${Math.round(value)}%`;
  if (value >= 10) return `${value.toFixed(0)}%`;
  return `${value.toFixed(1)}%`;
}

function formatByteRate(bytesPerSecond: number): string {
  if (!Number.isFinite(bytesPerSecond) || bytesPerSecond < 1024) return "0 B/s";
  return `${formatBytes(bytesPerSecond)}/s`;
}

function RadialGaugeCard({
  accent,
  label,
  percent,
  subtitle,
  tooltip,
  level,
}: {
  readonly accent: RingAccent;
  readonly label: string;
  readonly percent: number | null;
  readonly subtitle: string;
  readonly tooltip: string | undefined;
  readonly level: HostPressureLevel | undefined;
}) {
  const clamped = percent === null ? 0 : Math.max(0, Math.min(100, percent));
  const strokeDashoffset = RING_CIRCUMFERENCE * (1 - clamped / 100);
  const strokeColor = ringStrokeColor(accent, level, percent);
  const isSevere = level === "severe" || (percent !== null && percent >= 90);
  const isElevated = !isSevere && (level === "elevated" || (percent !== null && percent >= 75));

  const card = (
    <div
      className={cn(
        "flex flex-col items-center rounded-xl border px-2 py-2.5 transition-colors",
        isSevere
          ? "border-error/40 bg-error/8"
          : isElevated
            ? "border-warning/35 bg-warning/8"
            : "border-border/55 bg-muted/25",
      )}
    >
      <div className="relative flex size-14 items-center justify-center">
        <svg
          width={RING_SIZE}
          height={RING_SIZE}
          viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`}
          className="-rotate-90 overflow-visible"
          aria-hidden="true"
        >
          <circle
            cx={RING_SIZE / 2}
            cy={RING_SIZE / 2}
            r={RING_RADIUS}
            fill="none"
            stroke="currentColor"
            strokeWidth={RING_STROKE}
            className="text-muted/70"
          />
          {percent !== null ? (
            <circle
              cx={RING_SIZE / 2}
              cy={RING_SIZE / 2}
              r={RING_RADIUS}
              fill="none"
              stroke={strokeColor}
              strokeWidth={RING_STROKE}
              strokeLinecap="round"
              strokeDasharray={RING_CIRCUMFERENCE}
              strokeDashoffset={strokeDashoffset}
              style={{
                filter: `drop-shadow(0 0 4px color-mix(in srgb, ${strokeColor} 35%, transparent))`,
                transition: "stroke-dashoffset 450ms ease-out, stroke 250ms ease-out",
              }}
            />
          ) : null}
        </svg>
        <span
          className={cn(
            "absolute font-mono text-xs font-semibold tracking-tight tabular-nums",
            isSevere
              ? "text-error-foreground"
              : isElevated
                ? "text-warning-foreground"
                : "text-foreground",
          )}
        >
          {percent !== null ? `${percent}%` : "--"}
        </span>
      </div>
      <span className="mt-1.5 text-3xs font-semibold uppercase tracking-wider text-muted-foreground/85">
        {label}
      </span>
      <span className="mt-0.5 max-w-full truncate font-mono text-3xs leading-tight text-muted-foreground tabular-nums">
        {subtitle}
      </span>
    </div>
  );

  if (!tooltip) return card;
  return <SharedTooltipTrigger render={card} label={tooltip} />;
}

const MachineSwitcherTab = memo(function MachineSwitcherTab({
  environmentId,
  label,
  machine,
  liveCount,
  isSelected,
  onSelect,
}: {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly machine: EnvironmentMachineKind;
  readonly liveCount: number;
  readonly isSelected: boolean;
  readonly onSelect: () => void;
}) {
  const result = useAtomValue(serverEnvironment.liveHostResources({ environmentId, input: {} }));
  const pressure = useAtomValue(environmentHostPressureAtom, (pressures) =>
    pressures.get(environmentId),
  );
  const snapshot = result._tag === "Success" ? result.value : null;
  const worst = pressure ? worstHostPressureLevel(pressure) : "none";
  const cpuPercent =
    snapshot?.cpuUtilization != null ? Math.round(snapshot.cpuUtilization * 100) : null;

  return (
    <button
      type="button"
      onClick={onSelect}
      className={cn(
        "flex min-w-0 cursor-pointer items-center gap-1.5 rounded-lg px-2 py-1.5 text-left transition-all outline-hidden ring-ring focus-visible:ring-2 focus-visible:ring-inset",
        isSelected
          ? "bg-background/95 text-foreground shadow-xs ring-1 ring-border/80"
          : "text-muted-foreground hover:bg-muted/50 hover:text-foreground/90",
      )}
    >
      <span className="relative shrink-0">
        <EnvironmentMachineIcon kind={machine} className="size-3.5" />
        <span
          aria-hidden="true"
          className={cn(
            "absolute -right-0.5 -bottom-0.5 size-1.5 rounded-full ring-1 ring-background",
            pressureDotClass(worst),
          )}
        />
      </span>
      <span className="min-w-0 flex-1 truncate text-xs font-medium">{label}</span>
      <span className="flex shrink-0 items-center gap-1 font-mono text-3xs tabular-nums">
        {cpuPercent !== null ? (
          <span className={cn(isSelected ? "text-foreground/85" : "text-muted-foreground/80")}>
            {`${cpuPercent}%`}
          </span>
        ) : null}
        {liveCount > 0 ? (
          <span className="rounded-sm bg-primary/15 px-1 py-px text-3xs font-medium text-primary">
            {liveCount}
          </span>
        ) : null}
      </span>
    </button>
  );
});

const MachineVitalsDetail = memo(function MachineVitalsDetail({
  environmentId,
  label,
  machine,
  liveCount,
  showIdentityHeader,
  onSelectThread,
}: {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly machine: EnvironmentMachineKind;
  readonly liveCount: number;
  readonly showIdentityHeader: boolean;
  readonly onSelectThread: (envId: EnvironmentId, threadId: ThreadId) => void;
}) {
  const gt = useGT();
  const sparklineId = useId();
  const hostResult = useAtomValue(
    serverEnvironment.liveHostResources({ environmentId, input: {} }),
  );
  const pressure = useAtomValue(environmentHostPressureAtom, (pressures) =>
    pressures.get(environmentId),
  );
  const telemetry = useResourceTelemetry(environmentId);
  const history = useResourceTelemetryHistory(HISTORY_WINDOW_INPUT, environmentId);

  const snapshot = hostResult._tag === "Success" ? hostResult.value : null;
  const cpuPercent =
    snapshot?.cpuUtilization != null ? Math.round(snapshot.cpuUtilization * 100) : null;
  const usedMemory =
    snapshot != null
      ? Math.max(0, snapshot.totalMemoryBytes - snapshot.availableMemoryBytes)
      : null;
  const memPercent =
    snapshot != null && snapshot.totalMemoryBytes > 0 && usedMemory !== null
      ? Math.round((usedMemory / snapshot.totalMemoryBytes) * 100)
      : null;
  const storage = snapshot ? summarizeHostStorage(snapshot) : null;

  const activePressures = describeActivePressures(pressure);
  const telemetryData = telemetry.data;
  const allT3 = telemetryData?.groups.allT3 ?? null;
  const backendGroup = telemetryData?.groups.backend ?? null;
  const electronGroup = telemetryData?.groups.electron ?? null;
  const power = telemetryData?.power ?? null;
  const speedLimitPercent =
    telemetryData !== null && Option.isSome(telemetryData.speedLimitPercent)
      ? Math.round(telemetryData.speedLimitPercent.value)
      : null;
  const topProcesses = telemetryData ? selectTopProcesses(telemetryData.processes, 4) : [];
  const sparkline = history.data
    ? buildCpuSparklineGeometry(history.data.buckets, SPARKLINE_WIDTH, SPARKLINE_HEIGHT)
    : null;

  const pressureLabel = (kind: HostPressureKind): string => {
    switch (kind) {
      case "cpu":
        return gt`CPU stall`;
      case "memory":
        return gt`Memory pressure`;
      case "io":
        return gt`Disk I/O wait`;
      case "disk":
        return gt`Low disk`;
    }
  };

  const thermalState = power?.thermalState ?? "unknown";
  const showThermal = thermalState !== "unknown";
  const thermalLabel =
    thermalState === "nominal"
      ? gt`Cool`
      : thermalState === "fair"
        ? gt`Warm`
        : thermalState === "serious"
          ? gt`Hot`
          : gt`Critical`;

  const maxProcRss = topProcesses.reduce((max, proc) => Math.max(max, proc.residentBytes), 1);

  return (
    <div className="flex flex-col gap-2.5">
      {showIdentityHeader ? (
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex min-w-0 items-center gap-1.5 text-xs font-medium text-foreground">
            <EnvironmentMachineIcon
              kind={machine}
              className="size-3.5 shrink-0 text-muted-foreground"
            />
            <span className="truncate">{label}</span>
          </span>
          {snapshot ? (
            <span className="shrink-0 font-mono text-3xs text-muted-foreground tabular-nums">
              {gt`${{ cores: snapshot.cpuCount }}c · ${{ ram: formatBytes(snapshot.totalMemoryBytes) }}`}
            </span>
          ) : null}
        </div>
      ) : null}

      <div className="grid grid-cols-3 gap-2">
        <RadialGaugeCard
          accent="cpu"
          label={gt`CPU`}
          percent={cpuPercent}
          subtitle={snapshot ? gt`${{ cores: snapshot.cpuCount }} cores` : gt`Sampling...`}
          tooltip={
            snapshot && cpuPercent !== null
              ? gt`${{ pct: cpuPercent }}% host CPU across ${{ cores: snapshot.cpuCount }} cores`
              : undefined
          }
          level={pressure?.cpu}
        />
        <RadialGaugeCard
          accent="memory"
          label={gt`Memory`}
          percent={memPercent}
          subtitle={
            usedMemory !== null && snapshot
              ? `${formatBytes(usedMemory)} / ${formatBytes(snapshot.totalMemoryBytes)}`
              : gt`Sampling...`
          }
          tooltip={
            snapshot
              ? gt`${{ avail: formatBytes(snapshot.availableMemoryBytes) }} available of ${{ total: formatBytes(snapshot.totalMemoryBytes) }}`
              : undefined
          }
          level={pressure?.memory}
        />
        <RadialGaugeCard
          accent="disk"
          label={gt`Disk`}
          percent={storage ? storage.primary.usedPercent : null}
          subtitle={
            storage
              ? gt`${{ free: formatBytes(storage.primary.freeBytes) }} free`
              : snapshot
                ? gt`N/A`
                : gt`Sampling...`
          }
          tooltip={
            storage
              ? gt`${{ used: formatBytes(storage.primary.usedBytes) }} used of ${{ total: formatBytes(storage.primary.totalBytes) }}`
              : undefined
          }
          level={pressure?.disk}
        />
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <span
          className={cn(
            "inline-flex items-center gap-1.5 rounded-md border px-1.5 py-0.5 text-3xs font-medium tabular-nums",
            liveCount > 0
              ? "border-primary/30 bg-primary/10 text-primary"
              : "border-border/50 bg-muted/35 text-muted-foreground",
          )}
        >
          <span
            aria-hidden="true"
            className={cn(
              "size-1.5 rounded-full",
              liveCount > 0 ? "animate-pulse bg-primary" : "bg-muted-foreground/50",
            )}
          />
          {liveCount > 0 ? gt`${{ count: liveCount }} live agents` : gt`Idle`}
        </span>

        {showThermal ? (
          <span
            className={cn(
              "inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-3xs font-medium",
              thermalState === "critical" || thermalState === "serious"
                ? "border-error/35 bg-error/10 text-error-foreground"
                : thermalState === "fair"
                  ? "border-warning/35 bg-warning/10 text-warning-foreground"
                  : "border-border/50 bg-muted/35 text-muted-foreground",
            )}
          >
            {thermalState === "serious" || thermalState === "critical" ? (
              <FlameIcon className="size-2.5" />
            ) : (
              <ThermometerIcon className="size-2.5" />
            )}
            {thermalLabel}
          </span>
        ) : null}

        {speedLimitPercent !== null && speedLimitPercent < 100 ? (
          <span className="inline-flex items-center gap-1 rounded-md border border-warning/35 bg-warning/10 px-1.5 py-0.5 font-mono text-3xs font-medium text-warning-foreground tabular-nums">
            <ZapIcon className="size-2.5" />
            {gt`Throttled ${{ pct: speedLimitPercent }}%`}
          </span>
        ) : null}

        {power?.onBattery === "true" ? (
          <span className="inline-flex items-center gap-1 rounded-md border border-border/50 bg-muted/35 px-1.5 py-0.5 text-3xs font-medium text-muted-foreground">
            <BatteryIcon className="size-2.5" />
            {power.lowPowerMode === "true" ? gt`Low power` : gt`Battery`}
          </span>
        ) : null}

        {activePressures.map((tag) => (
          <span
            key={tag.kind}
            className={cn(
              "inline-flex items-center rounded-md border px-1.5 py-0.5 text-3xs font-medium",
              tag.level === "severe"
                ? "border-error/40 bg-error/12 text-error-foreground"
                : "border-warning/40 bg-warning/12 text-warning-foreground",
            )}
          >
            {pressureLabel(tag.kind)}
          </span>
        ))}
      </div>

      {pressure && pressure.heaviestAgents.length > 0 ? (
        <div className="rounded-xl border border-warning/35 bg-warning/8 p-2">
          <div className="flex items-center justify-between gap-2 text-3xs font-semibold uppercase tracking-wider text-warning-foreground">
            <span>{gt`Heaviest agents`}</span>
            <span>{gt`Active load`}</span>
          </div>
          <div className="mt-1.5 flex flex-col gap-1">
            {pressure.heaviestAgents.slice(0, 3).map((agent) => {
              const rowContent = (
                <>
                  <span className="min-w-0 flex-1 truncate font-medium text-foreground">
                    {agent.agent}
                  </span>
                  <span className="shrink-0 font-mono text-3xs text-muted-foreground tabular-nums">
                    {agent.cpuCores !== null
                      ? `${agent.cpuCores.toFixed(1)}c · ${formatBytes(agent.memoryBytes)}`
                      : formatBytes(agent.memoryBytes)}
                  </span>
                </>
              );
              if (agent.threadId !== null) {
                const targetThreadId = agent.threadId;
                return (
                  <button
                    key={`${agent.agent}-${targetThreadId}`}
                    type="button"
                    onClick={() => onSelectThread(environmentId, targetThreadId)}
                    className="flex w-full cursor-pointer items-center gap-2 rounded-md bg-background/50 px-1.5 py-1 text-left text-2xs transition-colors hover:bg-background/85"
                  >
                    {rowContent}
                  </button>
                );
              }
              return (
                <div
                  key={`${agent.agent}-${agent.memoryBytes}-${agent.cpuCores ?? "none"}`}
                  className="flex items-center gap-2 rounded-md bg-background/35 px-1.5 py-1 text-2xs"
                >
                  {rowContent}
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      {allT3 !== null || sparkline !== null ? (
        <div className="rounded-xl border border-border/55 bg-muted/20 p-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1 text-3xs font-semibold uppercase tracking-wider text-muted-foreground/85">
              <ActivityIcon className="size-3 text-info" />
              {gt`T3 footprint`}
            </span>
            {allT3 !== null ? (
              <span className="font-mono text-3xs text-foreground/85 tabular-nums">
                {`${formatCpuValue(allT3.currentCpuPercent)} · ${formatBytes(allT3.currentRssBytes)} · ${allT3.processCount}p`}
              </span>
            ) : null}
          </div>

          {sparkline !== null ? (
            <div className="mt-2">
              <div className="relative h-10 w-full overflow-hidden rounded-md bg-background/40 px-1 pt-1 text-info">
                <svg
                  viewBox={`0 0 ${SPARKLINE_WIDTH} ${SPARKLINE_HEIGHT}`}
                  preserveAspectRatio="none"
                  className="size-full overflow-visible"
                  aria-hidden="true"
                >
                  <defs>
                    <linearGradient id={sparklineId} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="currentColor" stopOpacity="0.32" />
                      <stop offset="100%" stopColor="currentColor" stopOpacity="0.02" />
                    </linearGradient>
                  </defs>
                  <path d={sparkline.areaPath} fill={`url(#${sparklineId})`} />
                  <path
                    d={sparkline.linePath}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <circle
                    cx={sparkline.lastPointX}
                    cy={sparkline.lastPointY}
                    r="2.5"
                    fill="currentColor"
                    style={{
                      filter:
                        "drop-shadow(0 0 4px color-mix(in srgb, var(--color-info) 70%, transparent))",
                    }}
                  />
                </svg>
                <span className="pointer-events-none absolute top-1 left-1.5 font-mono text-3xs text-muted-foreground/75 tabular-nums">
                  {gt`5m CPU · peak ${{ peak: formatCpuValue(sparkline.peakCpuPercent) }}`}
                </span>
              </div>
            </div>
          ) : null}

          {allT3 !== null ? (
            <div className="mt-2 grid grid-cols-3 gap-1.5 border-t border-border/45 pt-2 text-3xs tabular-nums">
              <div className="min-w-0">
                <div className="text-muted-foreground/70">{gt`Peak RAM`}</div>
                <div className="truncate font-mono font-medium text-foreground/90">
                  {formatBytes(allT3.peakRssBytes)}
                </div>
              </div>
              <div className="min-w-0">
                <div className="text-muted-foreground/70">
                  {electronGroup && electronGroup.processCount > 0 ? gt`Backend / UI` : gt`Backend`}
                </div>
                <div className="truncate font-mono font-medium text-foreground/90">
                  {backendGroup
                    ? electronGroup && electronGroup.processCount > 0
                      ? `${formatBytes(backendGroup.currentRssBytes)} / ${formatBytes(electronGroup.currentRssBytes)}`
                      : formatBytes(backendGroup.currentRssBytes)
                    : formatBytes(allT3.currentRssBytes)}
                </div>
              </div>
              <div className="min-w-0 text-right">
                <div className="text-muted-foreground/70">{gt`Disk I/O`}</div>
                <div className="truncate font-mono font-medium text-foreground/90">
                  {formatByteRate(allT3.ioReadBytesPerSecond + allT3.ioWriteBytesPerSecond)}
                </div>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {topProcesses.length > 0 ? (
        <div className="rounded-xl border border-border/55 bg-muted/20 p-2.5">
          <div className="flex items-center justify-between gap-2 text-3xs font-semibold uppercase tracking-wider text-muted-foreground/85">
            <span>{gt`Top processes`}</span>
            <span className="font-mono font-normal tracking-normal text-muted-foreground/70">
              {gt`CPU / RAM`}
            </span>
          </div>
          <div className="mt-1.5 flex flex-col gap-1">
            {topProcesses.map((proc) => {
              const ramFill = Math.max(4, Math.min(100, (proc.residentBytes / maxProcRss) * 100));
              return (
                <div
                  key={proc.pid}
                  className="relative flex items-center gap-2 overflow-hidden rounded-md px-1.5 py-1 text-2xs"
                >
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-y-0 left-0 rounded-md bg-muted/50"
                    style={{ width: `${ramFill.toFixed(0)}%` }}
                  />
                  <span
                    aria-hidden="true"
                    className={cn(
                      "relative size-1.5 shrink-0 rounded-full",
                      categoryDotClass(proc.category),
                    )}
                  />
                  <span className="relative min-w-0 flex-1 truncate font-mono text-2xs text-foreground/90">
                    {proc.name}
                  </span>
                  <span className="relative shrink-0 font-mono text-3xs text-muted-foreground tabular-nums">
                    {formatCpuValue(proc.cpuPercent)}
                  </span>
                  <span className="relative w-14 shrink-0 text-right font-mono text-3xs font-medium text-foreground/85 tabular-nums">
                    {formatBytes(proc.residentBytes)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      {storage && storage.disks.length > 1 ? (
        <div className="rounded-xl border border-border/55 bg-muted/20 p-2.5">
          <div className="flex items-center gap-1 text-3xs font-semibold uppercase tracking-wider text-muted-foreground/85">
            <HardDriveIcon className="size-3 text-success" />
            <span>{gt`Volumes`}</span>
          </div>
          <div className="mt-1.5 flex flex-col gap-1.5">
            {storage.disks.slice(0, 4).map((disk) => (
              <div key={disk.mount} className="flex flex-col gap-0.5">
                <div className="flex items-center justify-between gap-2 text-3xs">
                  <span className="flex min-w-0 items-center gap-1">
                    <span className="truncate font-medium text-foreground/90">
                      {disk.displayName}
                    </span>
                    {disk.isT3Storage ? (
                      <span className="shrink-0 rounded-sm bg-primary/15 px-1 py-px font-mono text-3xs text-primary">
                        T3
                      </span>
                    ) : null}
                  </span>
                  <span className="shrink-0 font-mono text-muted-foreground tabular-nums">
                    {gt`${{ free: formatBytes(disk.freeBytes) }} free · ${{ pct: disk.usedPercent }}%`}
                  </span>
                </div>
                <div className="h-1 w-full overflow-hidden rounded-full bg-muted/70">
                  <div
                    className={cn(
                      "h-full rounded-full",
                      disk.usedPercent >= 90
                        ? "bg-error"
                        : disk.usedPercent >= 75
                          ? "bg-warning"
                          : "bg-success/80",
                    )}
                    style={{ width: `${Math.max(2, Math.min(100, disk.usedPercent))}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
});

export const SidebarMachineVitalsButton = memo(function SidebarMachineVitalsButton() {
  const gt = useGT();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [selectedEnvId, setSelectedEnvId] = useState<EnvironmentId | null>(null);
  const configs = useServerConfigs();
  const presentations = useAtomValue(environmentPresentations.presentationsAtom);
  const machineById = useAtomValue(environmentSummaries.machineByIdAtom);
  const pressures = useAtomValue(environmentHostPressureAtom);
  const threads = useQuietThreadShells();

  const connectedMachines = [...configs]
    .filter(([envId]) => presentations.get(envId)?.connection.phase === "connected")
    .map(([environmentId, config]) => ({
      environmentId,
      label: config.environment.label,
      machine: machineById.get(environmentId) ?? ("server" as const),
    }));

  if (connectedMachines.length === 0) return null;

  const liveCountByEnv = new Map<EnvironmentId, number>();
  let totalLive = 0;
  for (const thread of threads) {
    if (classifyLiveAgentPriority(thread) !== null) {
      liveCountByEnv.set(thread.environmentId, (liveCountByEnv.get(thread.environmentId) ?? 0) + 1);
      totalLive += 1;
    }
  }

  let worstOverall: HostPressureLevel = "none";
  for (const machine of connectedMachines) {
    const pressure = pressures.get(machine.environmentId);
    if (!pressure) continue;
    const level = worstHostPressureLevel(pressure);
    if (level === "severe") {
      worstOverall = "severe";
      break;
    }
    if (level === "elevated") {
      worstOverall = "elevated";
    }
  }

  const defaultMachineId = pickDefaultMachineId(
    connectedMachines.map((machine) => ({
      environmentId: machine.environmentId,
      pressure: pressures.get(machine.environmentId),
      liveCount: liveCountByEnv.get(machine.environmentId) ?? 0,
    })),
  );
  const activeMachine =
    connectedMachines.find((machine) => machine.environmentId === selectedEnvId) ??
    connectedMachines.find((machine) => machine.environmentId === defaultMachineId) ??
    connectedMachines[0]!;

  const tooltipLabel =
    totalLive > 0
      ? gt`Machine vitals · ${{ machines: connectedMachines.length }} online · ${{ live: totalLive }} live`
      : gt`Machine vitals · ${{ machines: connectedMachines.length }} online`;

  const overallStatusLabel =
    worstOverall === "severe"
      ? gt`High load`
      : worstOverall === "elevated"
        ? gt`Busy`
        : gt`Healthy`;

  const handleOpenDiagnostics = () => {
    setOpen(false);
    void navigate({ to: "/settings/diagnostics" });
  };

  const handleSelectThread = (environmentId: EnvironmentId, threadId: ThreadId) => {
    setOpen(false);
    void navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams({ environmentId, threadId }),
    });
  };

  return (
    <SidebarMenuItem className="shrink-0">
      <Popover open={open} onOpenChange={setOpen}>
        <SharedTooltipTrigger
          render={
            <PopoverTrigger
              render={
                <SidebarMenuButton
                  aria-label={gt`Machine vitals`}
                  aria-expanded={open}
                  isActive={open}
                  size="icon"
                  className="relative"
                >
                  <CpuIcon />
                  <span
                    aria-hidden="true"
                    className={cn(
                      "absolute top-1.5 right-1.5 size-1.5 rounded-full ring-1 ring-sidebar",
                      pressureDotClass(worstOverall),
                    )}
                  />
                </SidebarMenuButton>
              }
            />
          }
          label={tooltipLabel}
        />
        <PopoverPopup side="top" align="start" padding="compact" className="w-[22rem]">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <PopoverTitle>{gt`Machine vitals`}</PopoverTitle>
              <span
                className={cn(
                  "inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-3xs leading-none font-medium",
                  worstOverall === "severe"
                    ? "bg-error/15 text-error-foreground"
                    : worstOverall === "elevated"
                      ? "bg-warning/15 text-warning-foreground"
                      : "bg-success/15 text-success-foreground",
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn("size-1.5 rounded-full", pressureDotClass(worstOverall))}
                />
                {overallStatusLabel}
              </span>
            </div>
            <button
              type="button"
              onClick={handleOpenDiagnostics}
              className="inline-flex cursor-pointer items-center gap-0.5 rounded-md px-1.5 py-0.5 text-3xs font-medium text-muted-foreground transition-colors outline-hidden ring-ring hover:bg-muted/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset"
            >
              <span>{gt`Diagnostics`}</span>
              <ArrowUpRightIcon className="size-3" />
            </button>
          </div>

          {open ? (
            <div className="mt-2.5 flex flex-col gap-2.5">
              {connectedMachines.length > 1 ? (
                <div className="grid grid-cols-2 gap-1 rounded-xl border border-border/55 bg-muted/35 p-1">
                  {connectedMachines.map((machine) => (
                    <MachineSwitcherTab
                      key={machine.environmentId}
                      environmentId={machine.environmentId}
                      label={machine.label}
                      machine={machine.machine}
                      liveCount={liveCountByEnv.get(machine.environmentId) ?? 0}
                      isSelected={machine.environmentId === activeMachine.environmentId}
                      onSelect={() => setSelectedEnvId(machine.environmentId)}
                    />
                  ))}
                </div>
              ) : null}

              <MachineVitalsDetail
                key={activeMachine.environmentId}
                environmentId={activeMachine.environmentId}
                label={activeMachine.label}
                machine={activeMachine.machine}
                liveCount={liveCountByEnv.get(activeMachine.environmentId) ?? 0}
                showIdentityHeader={connectedMachines.length === 1}
                onSelectThread={handleSelectThread}
              />
            </div>
          ) : null}
        </PopoverPopup>
      </Popover>
    </SidebarMenuItem>
  );
});

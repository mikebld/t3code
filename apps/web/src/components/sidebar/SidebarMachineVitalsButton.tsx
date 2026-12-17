import { useAtomValue } from "@effect/atom-react";
import {
  type EnvironmentId,
  type EnvironmentMachineKind,
  type HostPressureLevel,
  worstHostPressureLevel,
} from "@t3tools/contracts";
import { useGT } from "gt-react";
import { CpuIcon } from "lucide-react";
import { memo, useState } from "react";

import { formatBytes } from "../../lib/formatBytes";
import { cn } from "../../lib/utils";
import { useQuietThreadShells, useServerConfigs } from "../../state/entities";
import {
  environmentHostPressureAtom,
  environmentPresentations,
  environmentSummaries,
} from "../../state/presentation";
import { serverEnvironment } from "../../state/server";
import { EnvironmentMachineIcon } from "../EnvironmentMachineIcon";
import { summarizeHostStorage } from "../chat/ThreadDetailsMachineLoad.logic";
import { Popover, PopoverPopup, PopoverTitle, PopoverTrigger } from "../ui/popover";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { SidebarMenuButton, SidebarMenuItem } from "../ui/sidebar";
import { classifyLiveAgentPriority } from "./SidebarLiveAgentsStrip.logic";

function pressureBarClass(level: HostPressureLevel | undefined, percent: number | null): string {
  if (level === "severe" || (percent !== null && percent >= 90)) return "bg-error";
  if (level === "elevated" || (percent !== null && percent >= 75)) return "bg-warning";
  return "bg-primary/70";
}

function VitalBarRow({
  label,
  valueText,
  percent,
  level,
}: {
  readonly label: string;
  readonly valueText: string;
  readonly percent: number | null;
  readonly level: HostPressureLevel | undefined;
}) {
  const clamped = percent === null ? 0 : Math.max(0, Math.min(100, percent));
  return (
    <div className="flex flex-col gap-0.5">
      <div className="flex items-center justify-between gap-2 text-3xs">
        <span className="text-muted-foreground">{label}</span>
        <span className="font-medium text-foreground/90 tabular-nums">{valueText}</span>
      </div>
      <div className="h-1 w-full overflow-hidden rounded-full bg-muted/60">
        <div
          className={cn(
            "h-full rounded-full transition-[width] duration-300",
            pressureBarClass(level, percent),
          )}
          style={{ width: `${clamped}%` }}
        />
      </div>
    </div>
  );
}

const MachineVitalsCard = memo(function MachineVitalsCard({
  environmentId,
  label,
  machine,
  liveCount,
}: {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly machine: EnvironmentMachineKind;
  readonly liveCount: number;
}) {
  const gt = useGT();
  const result = useAtomValue(serverEnvironment.liveHostResources({ environmentId, input: {} }));
  const pressure = useAtomValue(environmentHostPressureAtom, (pressures) =>
    pressures.get(environmentId),
  );
  const snapshot = result._tag === "Success" ? result.value : null;
  const worst = pressure ? worstHostPressureLevel(pressure) : "none";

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

  return (
    <div className="flex flex-col gap-1.5 rounded-lg border border-border/60 bg-muted/30 p-2">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex min-w-0 items-center gap-1.5 text-xs font-medium text-foreground">
          <EnvironmentMachineIcon
            kind={machine}
            className="size-3.5 shrink-0 text-muted-foreground"
          />
          <span className="truncate">{label}</span>
        </span>
        <span className="flex shrink-0 items-center gap-1">
          {worst !== "none" ? (
            <span
              className={cn(
                "rounded-sm px-1 py-0.5 text-3xs leading-none font-medium",
                worst === "severe"
                  ? "bg-error/15 text-error-foreground"
                  : "bg-warning/15 text-warning-foreground",
              )}
            >
              {worst === "severe" ? gt`High load` : gt`Busy`}
            </span>
          ) : null}
          <span className="rounded-sm bg-muted/75 px-1.5 py-0.5 text-3xs leading-none font-medium text-muted-foreground tabular-nums">
            {liveCount > 0 ? gt`${{ count: liveCount }} live` : gt`Idle`}
          </span>
        </span>
      </div>

      {snapshot === null ? (
        <p className="text-3xs text-muted-foreground">{gt`Sampling machine load...`}</p>
      ) : (
        <div className="flex flex-col gap-1.5">
          <VitalBarRow
            label={gt`CPU`}
            valueText={
              cpuPercent !== null
                ? gt`${{ pct: cpuPercent }}% · ${{ cores: snapshot.cpuCount }}c`
                : gt`${{ cores: snapshot.cpuCount }} cores`
            }
            percent={cpuPercent}
            level={pressure?.cpu}
          />
          <VitalBarRow
            label={gt`Memory`}
            valueText={
              usedMemory !== null
                ? `${formatBytes(usedMemory)} / ${formatBytes(snapshot.totalMemoryBytes)}`
                : gt`N/A`
            }
            percent={memPercent}
            level={pressure?.memory}
          />
          {storage ? (
            <VitalBarRow
              label={gt`Disk`}
              valueText={gt`${{ free: formatBytes(storage.primary.freeBytes) }} free`}
              percent={storage.primary.usedPercent}
              level={pressure?.disk}
            />
          ) : null}
        </div>
      )}
    </div>
  );
});

export const SidebarMachineVitalsButton = memo(function SidebarMachineVitalsButton() {
  const gt = useGT();
  const [open, setOpen] = useState(false);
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

  const dotClass =
    worstOverall === "severe"
      ? "bg-error"
      : worstOverall === "elevated"
        ? "bg-warning"
        : "bg-success";

  const tooltipLabel =
    totalLive > 0
      ? gt`Machine vitals · ${{ machines: connectedMachines.length }} online · ${{ live: totalLive }} live`
      : gt`Machine vitals · ${{ machines: connectedMachines.length }} online`;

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
                      dotClass,
                    )}
                  />
                </SidebarMenuButton>
              }
            />
          }
          label={tooltipLabel}
        />
        <PopoverPopup side="top" align="start" padding="compact" className="w-68">
          <div className="flex items-center justify-between gap-2">
            <PopoverTitle>{gt`Machine vitals`}</PopoverTitle>
            <span className="text-3xs text-muted-foreground tabular-nums">
              {gt`${{ count: connectedMachines.length }} online`}
            </span>
          </div>
          {open ? (
            <div className="mt-2 flex flex-col gap-2">
              {connectedMachines.map((machine) => (
                <MachineVitalsCard
                  key={machine.environmentId}
                  environmentId={machine.environmentId}
                  label={machine.label}
                  machine={machine.machine}
                  liveCount={liveCountByEnv.get(machine.environmentId) ?? 0}
                />
              ))}
            </div>
          ) : null}
        </PopoverPopup>
      </Popover>
    </SidebarMenuItem>
  );
});

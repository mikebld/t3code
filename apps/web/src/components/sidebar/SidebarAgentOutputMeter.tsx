import { PROVIDER_DISPLAY_NAMES, type ProviderDriverKind } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { ChartNoAxesColumnIcon, ChevronDownIcon } from "lucide-react";
import { memo } from "react";

import { cn } from "../../lib/utils";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { SidebarMenuButton, SidebarMenuItem } from "../ui/sidebar";
import { formatCompactTokenCount } from "./agentOutputMeter.logic";
import {
  setAgentOutputMeterOpen,
  toggleAgentOutputMeterOpen,
  useAgentOutputMeter,
} from "./agentOutputMeterStore";

const SVG_WIDTH = 200;
const SVG_HEIGHT = 72;
const PLOT_TOP = 12;
const PLOT_BOTTOM = 60;
const PLOT_HEIGHT = PLOT_BOTTOM - PLOT_TOP;

const SERIES_COLOR_BY_DRIVER: Readonly<Record<string, string>> = {
  antigravity: "#38bdf8",
  claudeAgent: "#d97757",
  codex: "var(--foreground)",
  openai: "var(--foreground)",
  anthropic: "#d97757",
  openrouter: "#a78bfa",
  ollama: "#34d399",
};

function seriesColorForDriver(driverKind: ProviderDriverKind): string {
  return SERIES_COLOR_BY_DRIVER[String(driverKind)] ?? "#60a5fa";
}

function driverDisplayName(driverKind: ProviderDriverKind): string {
  return PROVIDER_DISPLAY_NAMES[driverKind] ?? String(driverKind);
}

function yForRate(rate: number, scaleMax: number): number {
  const clamped = Math.max(0, Math.min(rate, scaleMax));
  return PLOT_BOTTOM - (clamped / scaleMax) * PLOT_HEIGHT;
}

function buildPolylinePath(points: readonly number[], scaleMax: number): string {
  if (points.length === 0) return "";
  if (points.length === 1) {
    const y = yForRate(points[0]!, scaleMax).toFixed(2);
    return `M 0 ${y} L ${SVG_WIDTH} ${y}`;
  }
  const stepX = SVG_WIDTH / (points.length - 1);
  let path = "";
  for (let index = 0; index < points.length; index += 1) {
    const x = (index * stepX).toFixed(2);
    const y = yForRate(points[index]!, scaleMax).toFixed(2);
    path += index === 0 ? `M ${x} ${y}` : ` L ${x} ${y}`;
  }
  return path;
}

export const SidebarAgentOutputMeter = memo(function SidebarAgentOutputMeter() {
  const gt = useGT();
  const { isOpen, snapshot } = useAgentOutputMeter();

  if (!isOpen) return null;

  const visibleSeries = snapshot.series.slice(0, 3);
  const drawOrder = [...visibleSeries].reverse();
  const topActive = visibleSeries.find((item) => item.currentTokPerSec > 0) ?? null;
  const activeGuideY = topActive ? yForRate(topActive.currentTokPerSec, snapshot.scaleMax) : null;
  const activeGuideColor = topActive ? seriesColorForDriver(topActive.driverKind) : undefined;
  const totalFormatted = formatCompactTokenCount(snapshot.totalTokensInWindow);

  // Offset overlapping idle badges cleanly along the bottom right so all logos remain visible.
  let idleIndex = 0;
  const badgeOffsets = new Map<ProviderDriverKind, number>();
  for (const item of visibleSeries) {
    if (item.currentTokPerSec === 0) {
      badgeOffsets.set(item.driverKind, idleIndex);
      idleIndex += 1;
    } else {
      badgeOffsets.set(item.driverKind, 0);
    }
  }

  return (
    <section
      aria-label={gt`Agent output`}
      data-sidebar-agent-output-meter
      className="mx-(--sidebar-row-content-inset) shrink-0 overflow-hidden rounded-xl border border-sidebar-border/80 bg-sidebar-control-surface/85 px-2.5 pt-2 pb-2 shadow-xs/5 backdrop-blur-xs"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-2xs font-medium text-sidebar-foreground/85">
          {gt`Agent output`}
        </span>
        <div className="flex shrink-0 items-center gap-1">
          <span className="text-2xs text-muted-foreground tabular-nums">
            {gt`${{ count: totalFormatted }} tok in 60s`}
          </span>
          <SharedTooltipTrigger
            render={
              <button
                type="button"
                aria-label={gt`Hide agent output meter`}
                onClick={() => setAgentOutputMeterOpen(false)}
                className="inline-flex size-4 cursor-pointer items-center justify-center rounded-sm text-muted-foreground transition-colors outline-hidden ring-ring hover:bg-sidebar-row-hover hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-inset"
              />
            }
            label={gt`Hide meter`}
            side="top"
          >
            <ChevronDownIcon className="size-3" />
          </SharedTooltipTrigger>
        </div>
      </div>

      <div className="relative mt-1.5 flex h-19 w-full items-stretch">
        <div className="pointer-events-none absolute top-0.5 left-0 z-10 flex flex-col gap-0.5">
          {visibleSeries.length === 0 ? (
            <span className="text-2xs text-muted-foreground tabular-nums">{gt`0 tok/s`}</span>
          ) : (
            visibleSeries.map((item) => {
              const color = seriesColorForDriver(item.driverKind);
              const isLive = item.currentTokPerSec > 0;
              return (
                <span
                  key={item.driverKind}
                  className="inline-flex items-center gap-1.5 text-2xs leading-tight font-medium tabular-nums"
                >
                  <ProviderInstanceIcon
                    driverKind={item.driverKind}
                    displayName={driverDisplayName(item.driverKind)}
                    size="compact"
                    iconClassName={cn("size-3", !isLive && "opacity-75")}
                  />
                  <span
                    className={cn(!isLive && "text-muted-foreground")}
                    style={isLive ? { color } : undefined}
                  >
                    {gt`${{ rate: item.currentTokPerSec }} tok/s`}
                  </span>
                </span>
              );
            })
          )}
        </div>

        <div className="relative mr-1 min-w-0 flex-1 pr-2.5">
          <svg
            aria-hidden="true"
            viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
            preserveAspectRatio="none"
            className="size-full overflow-visible"
          >
            <line
              x1={0}
              y1={PLOT_BOTTOM}
              x2={SVG_WIDTH}
              y2={PLOT_BOTTOM}
              stroke="currentColor"
              strokeOpacity={0.1}
              strokeWidth={1}
              vectorEffect="non-scaling-stroke"
            />
            {activeGuideY !== null && activeGuideColor !== undefined ? (
              <line
                x1={78}
                y1={activeGuideY}
                x2={SVG_WIDTH}
                y2={activeGuideY}
                stroke={activeGuideColor}
                strokeOpacity={0.35}
                strokeWidth={1}
                strokeDasharray="3 4"
                vectorEffect="non-scaling-stroke"
              />
            ) : null}
            {drawOrder.map((item) => {
              const color = seriesColorForDriver(item.driverKind);
              const linePath = buildPolylinePath(item.points, snapshot.scaleMax);
              const isLive = item.currentTokPerSec > 0;
              return (
                <path
                  key={item.driverKind}
                  d={linePath}
                  fill="none"
                  stroke={color}
                  strokeOpacity={isLive ? 0.95 : 0.65}
                  strokeWidth={isLive ? 1.85 : 1.35}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke"
                />
              );
            })}
          </svg>

          {drawOrder.map((item) => {
            const color = seriesColorForDriver(item.driverKind);
            const y = yForRate(item.currentTokPerSec, snapshot.scaleMax);
            const topPercent = (y / SVG_HEIGHT) * 100;
            const isLive = item.currentTokPerSec > 0;
            const idleOffset = badgeOffsets.get(item.driverKind) ?? 0;

            return (
              <span
                key={item.driverKind}
                aria-hidden="true"
                className="pointer-events-none absolute z-10 flex size-5 -translate-y-1/2 items-center justify-center rounded-full border bg-sidebar/95 transition-[top] duration-300 ease-out"
                style={{
                  top: `${topPercent}%`,
                  right: `${idleOffset * 8}px`,
                  borderColor: color,
                  boxShadow: isLive ? `0 0 10px -2px ${color}` : undefined,
                }}
              >
                <ProviderInstanceIcon
                  driverKind={item.driverKind}
                  displayName={driverDisplayName(item.driverKind)}
                  size="compact"
                  iconClassName="size-3"
                />
              </span>
            );
          })}
        </div>

        <div className="flex w-6 shrink-0 flex-col justify-between py-2 text-right text-3xs leading-none text-muted-foreground/55 tabular-nums">
          <span>{formatCompactTokenCount(snapshot.scaleMax)}</span>
          <span>{"0"}</span>
        </div>
      </div>
    </section>
  );
});

export const SidebarAgentOutputToggleItem = memo(function SidebarAgentOutputToggleItem() {
  const gt = useGT();
  const { isOpen, hasLiveOutput } = useAgentOutputMeter();
  const label = isOpen ? gt`Hide agent output meter` : gt`Show agent output meter`;

  return (
    <SidebarMenuItem className="shrink-0">
      <SharedTooltipTrigger
        render={
          <SidebarMenuButton
            aria-label={label}
            aria-pressed={isOpen}
            isActive={isOpen}
            onClick={toggleAgentOutputMeterOpen}
            size="icon"
            className="relative"
          >
            <ChartNoAxesColumnIcon />
            {!isOpen && hasLiveOutput ? (
              <span
                aria-hidden="true"
                className="absolute top-1.5 right-1.5 size-1.5 animate-pulse rounded-full bg-info"
              />
            ) : null}
          </SidebarMenuButton>
        }
        label={label}
      />
    </SidebarMenuItem>
  );
});

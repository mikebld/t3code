import { PROVIDER_DISPLAY_NAMES } from "@t3tools/contracts/model";
import type { ProviderDriverKind } from "@t3tools/contracts/providerInstance";
import { formatModelSlugName } from "@t3tools/shared/model";
import { formatTokens, formatUsd, makeWindow } from "@t3tools/shared/usageFormat";
import { isModelCostUnknown } from "@t3tools/shared/usageMerge";
import { useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { ArrowUpRightIcon, ChartNoAxesColumnIcon, ChevronDownIcon } from "lucide-react";
import {
  memo,
  useEffect,
  useId,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";

import { cn } from "../../lib/utils";
import { useUsage } from "../../state/usage";
import { buildThreadRouteParams } from "../../threadRoutes";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { PROVIDER_PRESENTATION } from "../usage/usageProviders";
import { Popover, PopoverPopup, PopoverTitle, PopoverTrigger } from "../ui/popover";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { SidebarMenuButton, SidebarMenuItem } from "../ui/sidebar";
import {
  buildSmoothMeterPaths,
  formatCompactTokenCount,
  OUTPUT_METER_BUCKET_COUNT,
  OUTPUT_METER_BUCKET_MS,
  type LiveThreadMeterMetrics,
} from "./agentOutputMeter.logic";
import {
  setAgentOutputMeterOpen,
  toggleAgentOutputMeterOpen,
  useAgentOutputMeter,
} from "./agentOutputMeterStore";
import { SidebarProviderLimits } from "./SidebarProviderLimits";
import { ThreadPrefetchButton } from "./ThreadPrefetchButton";

const SVG_WIDTH = 200;
const SVG_HEIGHT = 76;
const PLOT_TOP = 12;
const PLOT_BOTTOM = 64;
const PLOT_HEIGHT = PLOT_BOTTOM - PLOT_TOP;
const PLOT_MID = PLOT_TOP + PLOT_HEIGHT / 2;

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

type MeterTab = "live" | "today" | "7d";

const AgentUsageBurnPanel = memo(function AgentUsageBurnPanel({
  range,
}: {
  readonly range: "today" | "7d";
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const days = range === "today" ? 1 : 7;
  const windowInput = makeWindow(days);
  const { merged: rawMerged, shown, isPending } = useUsage(windowInput);
  const merged = shown?.merged ?? rawMerged;

  const providers = [...merged.providers]
    .filter((entry) => entry.totalTokens > 0 || entry.costUsd > 0)
    .sort((left, right) =>
      right.costUsd !== left.costUsd
        ? right.costUsd - left.costUsd
        : right.totalTokens - left.totalTokens,
    )
    .slice(0, 3);

  const topModels = [...merged.models]
    .filter((entry) => entry.totalTokens > 0 || entry.costUsd > 0)
    .sort((left, right) =>
      right.costUsd !== left.costUsd
        ? right.costUsd - left.costUsd
        : right.totalTokens - left.totalTokens,
    )
    .slice(0, 2);

  const maxProviderTokens = providers.reduce((max, entry) => Math.max(max, entry.totalTokens), 1);

  if (isPending && merged.totalTokens === 0) {
    return (
      <div className="mt-2 flex h-20 items-center justify-center text-3xs text-muted-foreground">
        {gt`Loading usage...`}
      </div>
    );
  }

  return (
    <div className="mt-1.5 flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <div className="flex min-w-0 items-baseline gap-1.5 tabular-nums">
          <span className="font-mono text-sm font-semibold tracking-tight text-sidebar-foreground">
            {formatUsd(merged.costUsd)}
          </span>
          <span className="truncate font-mono text-3xs text-muted-foreground">
            {gt`${{ tokens: formatTokens(merged.totalTokens) }} tok`}
          </span>
        </div>
        <button
          type="button"
          onClick={() => void navigate({ to: "/usage" })}
          className="inline-flex cursor-pointer items-center gap-0.5 rounded-sm px-1 py-0.5 text-3xs font-medium text-muted-foreground transition-colors outline-hidden ring-ring hover:bg-sidebar-row-hover hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-inset"
        >
          <span>{gt`Usage`}</span>
          <ArrowUpRightIcon className="size-2.5" />
        </button>
      </div>

      {providers.length === 0 ? (
        <p className="py-2 text-center text-3xs text-muted-foreground">
          {range === "today" ? gt`No usage recorded today.` : gt`No usage in the last 7 days.`}
        </p>
      ) : (
        <div className="flex flex-col gap-1">
          {providers.map((entry) => {
            const presentation = PROVIDER_PRESENTATION[entry.provider];
            const fillPct = Math.max(
              6,
              Math.min(100, (entry.totalTokens / maxProviderTokens) * 100),
            );
            return (
              <div
                key={entry.provider}
                className="relative flex items-center gap-1.5 overflow-hidden rounded-sm px-1 py-0.5 text-3xs"
              >
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 left-0 rounded-sm bg-muted/45"
                  style={{ width: `${fillPct.toFixed(0)}%` }}
                />
                <ProviderInstanceIcon
                  driverKind={presentation.driverKind}
                  displayName={presentation.label}
                  size="compact"
                  iconClassName="relative size-2.5 shrink-0"
                />
                <span className="relative min-w-0 flex-1 truncate font-medium text-sidebar-foreground/90">
                  {presentation.label}
                </span>
                <span className="relative shrink-0 font-mono text-muted-foreground tabular-nums">
                  {formatTokens(entry.totalTokens)}
                </span>
                {entry.costUsd > 0 ? (
                  <span className="relative w-11 shrink-0 text-right font-mono font-medium text-sidebar-foreground tabular-nums">
                    {formatUsd(entry.costUsd)}
                  </span>
                ) : null}
              </div>
            );
          })}
        </div>
      )}

      {topModels.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1 border-t border-sidebar-border/45 pt-1 text-3xs text-muted-foreground">
          {topModels.map((model) => (
            <span
              key={`${model.provider}:${model.model}`}
              className="inline-flex max-w-full items-center gap-1 truncate rounded-sm bg-muted/45 px-1 py-px font-mono tabular-nums"
            >
              <span className="truncate">{formatModelSlugName(model.model)}</span>
              {!isModelCostUnknown(model) && model.costUsd > 0 ? (
                <span className="shrink-0 text-sidebar-foreground/80">
                  {formatUsd(model.costUsd)}
                </span>
              ) : null}
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
});

export const SidebarAgentOutputMeter = memo(function SidebarAgentOutputMeter() {
  const gt = useGT();
  const navigate = useNavigate();
  const svgInstanceId = useId();
  const { isOpen, hasLiveOutput, snapshot } = useAgentOutputMeter();
  const [activeTab, setActiveTab] = useState<MeterTab>("live");
  const plotGroupRef = useRef<SVGGElement | null>(null);
  const plotAreaRef = useRef<HTMLDivElement | null>(null);
  const [hoverBucketIndex, setHoverBucketIndex] = useState<number | null>(null);

  const shouldGlide =
    activeTab === "live" && isOpen && (hasLiveOutput || snapshot.totalTokensInWindow > 0);
  const bucketOriginMs = snapshot.bucketOriginMs;
  const visibleIntervals = Math.max(1, OUTPUT_METER_BUCKET_COUNT - 1);
  const stepX = SVG_WIDTH / visibleIntervals;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- drives 60fps horizontal SVG glide via direct DOM transform while tokens are flowing
  useEffect(() => {
    const group = plotGroupRef.current;
    if (!group) return;
    if (!shouldGlide || hoverBucketIndex !== null) {
      group.setAttribute("transform", "translate(0 0)");
      return;
    }

    let frameId = 0;
    const renderFrame = () => {
      const elapsed = Math.max(0, Date.now() - bucketOriginMs);
      const phase = Math.min(1, elapsed / OUTPUT_METER_BUCKET_MS);
      group.setAttribute("transform", `translate(${(-phase * stepX).toFixed(2)} 0)`);
      frameId = window.requestAnimationFrame(renderFrame);
    };
    frameId = window.requestAnimationFrame(renderFrame);
    return () => {
      window.cancelAnimationFrame(frameId);
    };
  }, [bucketOriginMs, hoverBucketIndex, shouldGlide, stepX]);

  if (!isOpen) return null;

  const visibleSeries = snapshot.series.slice(0, 3);
  const drawOrder = [...visibleSeries].reverse();
  const topActive = visibleSeries.find((item) => item.currentTokPerSec > 0) ?? null;
  const activeGuideY = topActive ? yForRate(topActive.currentTokPerSec, snapshot.scaleMax) : null;
  const activeGuideColor = topActive ? seriesColorForDriver(topActive.driverKind) : undefined;
  const totalFormatted = formatCompactTokenCount(snapshot.totalTokensInWindow);
  const midScaleLabel = formatCompactTokenCount(snapshot.scaleMax / 2);

  // `points` has length `OUTPUT_METER_BUCKET_COUNT + 1`; indices `1..last` span 0..SVG_WIDTH.
  const maxVisibleIndex = OUTPUT_METER_BUCKET_COUNT;
  const clampedHoverIndex =
    hoverBucketIndex === null ? null : Math.max(1, Math.min(maxVisibleIndex, hoverBucketIndex));
  const hoverSecondsAgo =
    clampedHoverIndex === null
      ? null
      : Math.round(((maxVisibleIndex - clampedHoverIndex) * OUTPUT_METER_BUCKET_MS) / 1_000);
  const hoverFraction =
    clampedHoverIndex === null ? null : (clampedHoverIndex - 1) / visibleIntervals;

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

  const handlePlotPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const rect = plotAreaRef.current?.getBoundingClientRect();
    if (!rect) return;
    const plotWidth = rect.width - 10;
    if (plotWidth <= 0) return;
    const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / plotWidth));
    setHoverBucketIndex(1 + Math.round(ratio * visibleIntervals));
  };

  const clipId = `agent-output-clip-${svgInstanceId}`;
  const glowId = `agent-output-glow-${svgInstanceId}`;

  return (
    <section
      aria-label={gt`Agent output`}
      data-sidebar-agent-output-meter
      className="mx-(--sidebar-row-content-inset) shrink-0 overflow-hidden rounded-xl border border-sidebar-border/80 bg-sidebar-control-surface/85 px-2.5 pt-2 pb-2 shadow-xs/5 backdrop-blur-xs"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex min-w-0 items-center gap-1.5 text-2xs font-medium text-sidebar-foreground/85">
          <span
            aria-hidden="true"
            className={cn(
              "size-1.5 shrink-0 rounded-full transition-colors",
              hasLiveOutput ? "animate-pulse bg-info" : "bg-muted-foreground/40",
            )}
          />
          <span className="truncate">{gt`Agent output`}</span>
        </span>
        <div className="flex shrink-0 items-center gap-1">
          <div
            role="tablist"
            aria-label={gt`Agent output view`}
            className="inline-flex items-center rounded-md border border-sidebar-border/60 bg-muted/35 p-0.5 text-3xs"
          >
            {(
              [
                { id: "live", label: gt`Live` },
                { id: "today", label: gt`24h` },
                { id: "7d", label: gt`7d` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  "cursor-pointer rounded-sm px-1.5 py-px leading-tight font-medium transition-colors outline-hidden ring-ring focus-visible:ring-2 focus-visible:ring-inset",
                  activeTab === tab.id
                    ? "bg-background/90 text-sidebar-foreground shadow-2xs"
                    : "text-muted-foreground hover:text-sidebar-foreground",
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>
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

      <div className="flex items-end gap-1.5">
        <div className="min-w-0 flex-1 self-start">
          {activeTab !== "live" ? (
            <AgentUsageBurnPanel range={activeTab} />
          ) : (
            <>
              <div className="mt-0.5 flex items-center justify-end text-3xs text-muted-foreground tabular-nums">
                <span>
                  {hoverSecondsAgo !== null && snapshot.peakTokPerSec > 0
                    ? gt`Peak ${{ rate: snapshot.peakTokPerSec }}/s`
                    : gt`${{ count: totalFormatted }} tok in 60s`}
                </span>
              </div>

              <div className="relative mt-1 flex h-20 w-full items-stretch">
                <div className="pointer-events-none absolute top-0 left-0 z-20 flex flex-col gap-0.5">
                  {hoverSecondsAgo !== null ? (
                    <span className="mb-0.5 w-fit rounded-sm bg-sidebar/90 px-1 py-0.5 text-3xs leading-none font-medium text-muted-foreground tabular-nums ring-1 ring-inset ring-sidebar-border/70">
                      {hoverSecondsAgo === 0 ? gt`Now` : gt`${{ seconds: hoverSecondsAgo }}s ago`}
                    </span>
                  ) : null}
                  {visibleSeries.length === 0 ? (
                    <span className="text-2xs text-muted-foreground tabular-nums">{gt`0 tok/s`}</span>
                  ) : (
                    visibleSeries.map((item) => {
                      const color = seriesColorForDriver(item.driverKind);
                      const displayedRate =
                        clampedHoverIndex !== null
                          ? Math.round(item.points[clampedHoverIndex] ?? 0)
                          : item.currentTokPerSec;
                      const isLive = displayedRate > 0;
                      const isThinking = clampedHoverIndex === null && item.activity === "thinking";
                      const driverThreads: readonly LiveThreadMeterMetrics[] =
                        snapshot.threadsByDriver.get(item.driverKind) ?? [];
                      const legendRow = (
                        <>
                          <ProviderInstanceIcon
                            driverKind={item.driverKind}
                            displayName={driverDisplayName(item.driverKind)}
                            size="compact"
                            iconClassName={cn("size-3", !isLive && "opacity-70")}
                          />
                          <span
                            className={cn(!isLive && "text-muted-foreground")}
                            style={isLive ? { color } : undefined}
                          >
                            {gt`${{ rate: displayedRate }} tok/s`}
                          </span>
                          {isThinking ? (
                            <span className="rounded-sm bg-muted/70 px-1 py-0.5 text-3xs leading-none font-normal text-muted-foreground">
                              {gt`thinking`}
                            </span>
                          ) : null}
                        </>
                      );

                      if (driverThreads.length === 0) {
                        return (
                          <span
                            key={item.driverKind}
                            className="inline-flex items-center gap-1.5 text-2xs leading-tight font-medium tabular-nums"
                          >
                            {legendRow}
                          </span>
                        );
                      }

                      return (
                        <Popover key={item.driverKind}>
                          <PopoverTrigger
                            render={
                              <button
                                type="button"
                                aria-label={gt`Inspect ${{ provider: driverDisplayName(item.driverKind) }} active threads`}
                                className="pointer-events-auto -mx-1 inline-flex w-fit cursor-pointer items-center gap-1.5 rounded-sm px-1 py-0.5 text-left text-2xs leading-tight font-medium tabular-nums transition-colors outline-hidden ring-ring hover:bg-sidebar-row-hover/80 focus-visible:ring-2 focus-visible:ring-inset"
                              />
                            }
                          >
                            {legendRow}
                          </PopoverTrigger>
                          <PopoverPopup side="top" align="start" padding="compact" className="w-64">
                            <div className="flex items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1.5">
                                <ProviderInstanceIcon
                                  driverKind={item.driverKind}
                                  displayName={driverDisplayName(item.driverKind)}
                                  size="compact"
                                  iconClassName="size-3.5"
                                />
                                <PopoverTitle>{driverDisplayName(item.driverKind)}</PopoverTitle>
                              </span>
                              <span
                                className="text-2xs font-medium tabular-nums"
                                style={isLive ? { color } : undefined}
                              >
                                {gt`${{ rate: item.currentTokPerSec }} tok/s`}
                              </span>
                            </div>
                            <ul className="mt-2 flex flex-col gap-1">
                              {driverThreads.map((entry) => (
                                <li key={entry.threadKey}>
                                  <ThreadPrefetchButton
                                    type="button"
                                    threadRef={entry.threadRef}
                                    onClick={() =>
                                      void navigate({
                                        to: "/$environmentId/$threadId",
                                        params: buildThreadRouteParams(entry.threadRef),
                                      })
                                    }
                                    className="flex w-full min-w-0 cursor-pointer items-center gap-2 rounded-md border border-border/50 bg-muted/35 px-2 py-1 text-left text-xs transition-colors outline-hidden ring-ring hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset"
                                  >
                                    <span className="min-w-0 flex-1 truncate text-foreground">
                                      {entry.title}
                                    </span>
                                    <span className="shrink-0 text-2xs tabular-nums text-muted-foreground">
                                      {entry.currentTokPerSec > 0
                                        ? gt`${{ rate: entry.currentTokPerSec }}/s`
                                        : gt`${{ count: formatCompactTokenCount(entry.totalTokensInWindow) }} tok`}
                                    </span>
                                  </ThreadPrefetchButton>
                                </li>
                              ))}
                            </ul>
                          </PopoverPopup>
                        </Popover>
                      );
                    })
                  )}
                </div>

                <div
                  ref={plotAreaRef}
                  onPointerMove={handlePlotPointerMove}
                  onPointerLeave={() => setHoverBucketIndex(null)}
                  className="relative mr-1 min-w-0 flex-1 cursor-crosshair pr-2.5"
                >
                  <svg
                    aria-hidden="true"
                    viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
                    preserveAspectRatio="none"
                    className="size-full overflow-visible"
                  >
                    <defs>
                      <clipPath id={clipId}>
                        <rect x={0} y={0} width={SVG_WIDTH} height={SVG_HEIGHT} />
                      </clipPath>
                      <filter id={glowId} x="-10%" y="-25%" width="120%" height="150%">
                        <feGaussianBlur stdDeviation="2.2" result="blur" />
                        <feMerge>
                          <feMergeNode in="blur" />
                          <feMergeNode in="SourceGraphic" />
                        </feMerge>
                      </filter>
                      {visibleSeries.map((item) => {
                        const color = seriesColorForDriver(item.driverKind);
                        return (
                          <linearGradient
                            key={item.driverKind}
                            id={`agent-output-fill-${svgInstanceId}-${String(item.driverKind)}`}
                            x1="0"
                            y1="0"
                            x2="0"
                            y2="1"
                          >
                            <stop offset="0%" stopColor={color} stopOpacity={0.22} />
                            <stop offset="85%" stopColor={color} stopOpacity={0.03} />
                            <stop offset="100%" stopColor={color} stopOpacity={0} />
                          </linearGradient>
                        );
                      })}
                    </defs>

                    {/* Subtle oscilloscope grid lines at 100%, 50%, and 0% */}
                    <line
                      x1={0}
                      y1={PLOT_TOP}
                      x2={SVG_WIDTH}
                      y2={PLOT_TOP}
                      stroke="currentColor"
                      strokeOpacity={0.06}
                      strokeWidth={1}
                      strokeDasharray="2 4"
                      vectorEffect="non-scaling-stroke"
                    />
                    <line
                      x1={0}
                      y1={PLOT_MID}
                      x2={SVG_WIDTH}
                      y2={PLOT_MID}
                      stroke="currentColor"
                      strokeOpacity={0.07}
                      strokeWidth={1}
                      strokeDasharray="2 4"
                      vectorEffect="non-scaling-stroke"
                    />
                    <line
                      x1={0}
                      y1={PLOT_BOTTOM}
                      x2={SVG_WIDTH}
                      y2={PLOT_BOTTOM}
                      stroke="currentColor"
                      strokeOpacity={0.14}
                      strokeWidth={1}
                      vectorEffect="non-scaling-stroke"
                    />

                    {activeGuideY !== null &&
                    activeGuideColor !== undefined &&
                    hoverFraction === null ? (
                      <line
                        x1={78}
                        y1={activeGuideY}
                        x2={SVG_WIDTH}
                        y2={activeGuideY}
                        stroke={activeGuideColor}
                        strokeOpacity={0.32}
                        strokeWidth={1}
                        strokeDasharray="3 4"
                        vectorEffect="non-scaling-stroke"
                      />
                    ) : null}

                    <g clipPath={`url(#${clipId})`}>
                      <g ref={plotGroupRef}>
                        {drawOrder.map((item) => {
                          const color = seriesColorForDriver(item.driverKind);
                          const { linePath, areaPath } = buildSmoothMeterPaths({
                            points: item.points,
                            scaleMax: snapshot.scaleMax,
                            width: SVG_WIDTH,
                            plotTop: PLOT_TOP,
                            plotBottom: PLOT_BOTTOM,
                          });
                          const isLive = item.currentTokPerSec > 0;
                          const hasHistory = item.totalTokensInWindow > 0;
                          const gradientId = `agent-output-fill-${svgInstanceId}-${String(item.driverKind)}`;
                          return (
                            <g key={item.driverKind}>
                              {hasHistory ? (
                                <path d={areaPath} fill={`url(#${gradientId})`} stroke="none" />
                              ) : null}
                              <path
                                d={linePath}
                                fill="none"
                                stroke={color}
                                strokeOpacity={isLive ? 0.98 : hasHistory ? 0.72 : 0.45}
                                strokeWidth={isLive ? 1.9 : 1.3}
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                filter={isLive ? `url(#${glowId})` : undefined}
                                vectorEffect="non-scaling-stroke"
                              />
                            </g>
                          );
                        })}
                      </g>
                    </g>
                  </svg>

                  {hoverFraction !== null && clampedHoverIndex !== null ? (
                    <>
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute top-1.5 bottom-1.5 z-10 w-px bg-sidebar-foreground/30"
                        style={{ left: `calc((100% - 10px) * ${hoverFraction.toFixed(4)})` }}
                      />
                      {drawOrder.map((item) => {
                        const color = seriesColorForDriver(item.driverKind);
                        const rate = item.points[clampedHoverIndex] ?? 0;
                        const y = yForRate(rate, snapshot.scaleMax);
                        const topPercent = (y / SVG_HEIGHT) * 100;
                        return (
                          <span
                            key={`scrub-${item.driverKind}`}
                            aria-hidden="true"
                            className="pointer-events-none absolute z-20 size-2 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-sidebar"
                            style={{
                              top: `${topPercent}%`,
                              left: `calc((100% - 10px) * ${hoverFraction.toFixed(4)})`,
                              backgroundColor: color,
                            }}
                          />
                        );
                      })}
                    </>
                  ) : null}

                  {drawOrder.map((item) => {
                    const color = seriesColorForDriver(item.driverKind);
                    const y = yForRate(item.currentTokPerSec, snapshot.scaleMax);
                    const topPercent = (y / SVG_HEIGHT) * 100;
                    const isLive = item.currentTokPerSec > 0;
                    const isThinking = item.activity === "thinking";
                    const idleOffset = badgeOffsets.get(item.driverKind) ?? 0;

                    return (
                      <span
                        key={item.driverKind}
                        aria-hidden="true"
                        className="pointer-events-none absolute z-10 flex size-5 -translate-y-1/2 items-center justify-center rounded-full bg-sidebar/95 transition-[top] duration-300 ease-out"
                        style={{
                          top: `${topPercent}%`,
                          right: `${idleOffset * 8}px`,
                          boxShadow: isLive
                            ? isThinking
                              ? `0 0 8px -2px ${color}`
                              : `0 0 12px -1px ${color}`
                            : undefined,
                        }}
                      >
                        <span
                          className={cn(
                            "pointer-events-none absolute inset-0 rounded-full border",
                            isThinking && "animate-spin border-dashed",
                          )}
                          style={{
                            borderColor: color,
                            opacity: isLive ? 0.95 : 0.65,
                            animationDuration: isThinking ? "6s" : undefined,
                          }}
                        />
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

                <div className="flex w-7 shrink-0 flex-col justify-between py-2 text-right text-3xs leading-none text-muted-foreground/55 tabular-nums">
                  <span>{formatCompactTokenCount(snapshot.scaleMax)}</span>
                  <span>{midScaleLabel}</span>
                  <span>{"0"}</span>
                </div>
              </div>
            </>
          )}
        </div>
        <SidebarProviderLimits />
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

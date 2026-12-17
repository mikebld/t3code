import { useAtomValue } from "@effect/atom-react";
import { settlePromise } from "@t3tools/client-runtime/state/runtime";
import { environmentIdsKey, refreshUsageLimits } from "@t3tools/client-runtime/state/usage";
import {
  collectLimitAccounts,
  collectLimitPools,
  type LimitPace,
  type LimitPoolWindow,
} from "@t3tools/shared/usageLimits";
import { formatDuration } from "@t3tools/shared/usageLimitsCopy";
import { useNavigate } from "@tanstack/react-router";
import { msg, useGT, useMessages } from "gt-react";
import { memo, useEffect, useEffectEvent } from "react";

import { useNowMinute } from "../../hooks/useNowMinute";
import { usePrimarySettings } from "../../hooks/useSettings";
import { cn } from "../../lib/utils";
import { environmentPresentations } from "../../state/presentation";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { formatUpcomingTimestamp } from "../../timestampFormat";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { nextPoolReset } from "../chat/ThreadDetailsUsage.logic";
import { providerClients } from "../settings/providerDriverMeta";
import { useSidebarMobile } from "../ui/sidebar";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { barColor } from "../usage/UsageLimits";
import { readUsagePagePreferences, saveUsagePagePreferences } from "../usage/usagePagePreferences";
import {
  buildSidebarProviderLimitRows,
  selectMostUrgentLimitWarning,
  sidebarLimitTone,
  type SidebarLimitMeter,
  type SidebarProviderLimitRow,
} from "./SidebarProviderLimits.logic";

const LIVE_REFRESH_INTERVAL_MS = 5 * 60_000;
const RING_VIEWBOX = 24;
const RING_CENTER = RING_VIEWBOX / 2;

const PACE_LABEL: Record<LimitPace, string> = {
  ahead: msg("Ahead of pace"),
  on: msg("On pace"),
  under: msg("Under pace"),
};

function ProgressRingArc({
  radius,
  strokeWidth,
  remaining,
  paceRemaining = null,
  color,
  secondary = false,
  onBackdrop = false,
}: {
  readonly radius: number;
  readonly strokeWidth: number;
  readonly remaining: number;
  readonly paceRemaining?: number | null;
  readonly color: string;
  readonly secondary?: boolean;
  readonly onBackdrop?: boolean;
}) {
  const clamped = Math.max(0, Math.min(100, remaining));
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - clamped / 100);
  const tone = sidebarLimitTone(clamped);
  const paceTick =
    paceRemaining !== null && paceRemaining > 1 && paceRemaining < 99
      ? (() => {
          const theta = (paceRemaining / 100) * 2 * Math.PI;
          const cos = Math.cos(theta);
          const sin = Math.sin(theta);
          const innerR = radius - 1.25;
          const outerR = radius + 1.25;
          return {
            x1: RING_CENTER + innerR * cos,
            y1: RING_CENTER + innerR * sin,
            x2: RING_CENTER + outerR * cos,
            y2: RING_CENTER + outerR * sin,
          };
        })()
      : null;

  return (
    <>
      <circle
        cx={RING_CENTER}
        cy={RING_CENTER}
        r={radius}
        fill="none"
        strokeWidth={strokeWidth}
        className={cn(
          clamped === 0
            ? "text-error/35"
            : onBackdrop
              ? "text-white/25"
              : "text-muted-foreground/20 dark:text-muted-foreground/20",
        )}
        stroke="currentColor"
      />
      {clamped > 0 ? (
        <circle
          cx={RING_CENTER}
          cy={RING_CENTER}
          r={radius}
          fill="none"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          strokeOpacity={tone === null && secondary ? 0.55 : 1}
          className={cn(
            "transition-[stroke-dashoffset] duration-300",
            tone === "error" ? "text-error" : tone === "warning" ? "text-warning" : null,
          )}
          stroke={tone === null ? color : "currentColor"}
        />
      ) : null}
      {paceTick !== null ? (
        <line
          x1={paceTick.x1}
          y1={paceTick.y1}
          x2={paceTick.x2}
          y2={paceTick.y2}
          stroke="currentColor"
          strokeWidth={1.05}
          strokeLinecap="round"
          className={onBackdrop ? "text-white/85" : "text-foreground/75"}
        />
      ) : null}
    </>
  );
}

function MeterBar({
  remaining,
  tick,
  color,
}: {
  readonly remaining: number;
  readonly tick: number | null;
  readonly color: string;
}) {
  const tone = sidebarLimitTone(remaining);
  return (
    <span className="relative block h-0.75 w-full rounded-full bg-muted-foreground/25 dark:bg-muted-foreground/20">
      {remaining > 0 ? (
        <span
          className={cn(
            "absolute inset-y-0 left-0 rounded-full transition-[width] duration-300",
            tone === "error" ? "bg-error" : tone === "warning" ? "bg-warning" : null,
          )}
          style={{
            width: `max(${remaining}%, 3px)`,
            ...(tone === null ? { backgroundColor: color } : {}),
          }}
        />
      ) : null}
      {tick !== null ? (
        <span
          aria-hidden
          className="absolute -top-0.5 h-1.75 w-px -translate-x-1/2 bg-foreground/70"
          style={{ left: `clamp(0.5px, ${tick}%, calc(100% - 0.5px))` }}
        />
      ) : null}
    </span>
  );
}

function WindowTooltipDetail({
  window,
  color,
  now,
  ringRole,
}: {
  readonly window: LimitPoolWindow;
  readonly color: string;
  readonly now: number;
  readonly ringRole: "outer" | "inner" | null;
}) {
  const gt = useGT();
  const m = useMessages();
  const timestampFormat = usePrimarySettings((settings) => settings.timestampFormat);
  const remaining = window.remainingPercent;
  const tone = sidebarLimitTone(remaining);
  const accounts = window.members.length;
  const next = nextPoolReset(window, now);
  const resetsAt = next?.member.window.resetsAt;
  const resetText =
    next && resetsAt
      ? accounts > 1
        ? gt`+${{ percent: next.restoresPercent }}% in ${{ duration: formatDuration(next.at - now, m) }} · ${{ time: formatUpcomingTimestamp(resetsAt, timestampFormat, now, undefined, m) }}`
        : gt`Resets in ${{ duration: formatDuration(next.at - now, m) }} · ${{ time: formatUpcomingTimestamp(resetsAt, timestampFormat, now, undefined, m) }}`
      : null;
  const metaParts = [window.pace ? m(PACE_LABEL[window.pace]) : null, resetText].filter(
    (part): part is string => part !== null,
  );
  const ringLabel = ringRole === "outer" ? gt`Outer` : ringRole === "inner" ? gt`Inner` : null;

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-baseline justify-between gap-3">
        <span className="flex min-w-0 items-baseline gap-1.5">
          <span className="truncate text-foreground/90">{window.label}</span>
          {ringLabel ? (
            <span className="shrink-0 text-3xs text-muted-foreground/75">{ringLabel}</span>
          ) : null}
        </span>
        <span
          className={cn(
            "shrink-0 font-medium tabular-nums",
            tone === "error"
              ? "text-error-foreground"
              : tone === "warning"
                ? "text-warning-foreground"
                : "text-foreground",
          )}
        >
          {gt`${{ remaining }}% left`}
        </span>
      </div>
      <MeterBar remaining={remaining} tick={window.paceRemainingPercent} color={color} />
      {metaParts.length > 0 ? (
        <span className="text-2xs text-muted-foreground tabular-nums">{metaParts.join(" · ")}</span>
      ) : null}
    </div>
  );
}

function ringRoleForWindow(
  window: LimitPoolWindow,
  meters: readonly SidebarLimitMeter[],
): "outer" | "inner" | null {
  if (meters.length < 2) return null;
  if (meters[0]?.window === window) return "outer";
  if (meters[1]?.window === window) return "inner";
  return null;
}

function ProviderLimitRing({
  row,
  now,
  onBackdrop,
  onOpenUsage,
}: {
  readonly row: SidebarProviderLimitRow;
  readonly now: number;
  readonly onBackdrop: boolean;
  readonly onOpenUsage: () => void;
}) {
  const gt = useGT();
  const fullLabel = providerClients.get(row.pool.driver)?.label ?? String(row.pool.driver);
  const color = barColor(row.pool.driver);
  const accounts = row.pool.accounts.length;
  const dual = row.meters.length >= 2;
  const outer = row.meters[0]!;
  const inner = dual ? row.meters[1]! : null;
  const meterSummary = row.meters
    .map((meter) => `${meter.shortLabel} ${meter.window.remainingPercent}%`)
    .join(", ");

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            aria-label={gt`${{ provider: fullLabel }}: ${{ summary: meterSummary }}`}
            onClick={onOpenUsage}
            className={cn(
              "group relative inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-(--control-radius) transition-colors outline-hidden ring-ring focus-visible:ring-2 focus-visible:ring-inset",
              onBackdrop
                ? "hover:bg-white/10 active:bg-white/15"
                : "hover:bg-sidebar-row-hover active:bg-sidebar-row-active",
            )}
          />
        }
      >
        <svg
          aria-hidden="true"
          viewBox={`0 0 ${RING_VIEWBOX} ${RING_VIEWBOX}`}
          className="size-5.5 -rotate-90"
        >
          <ProgressRingArc
            radius={dual ? 10.25 : 9.5}
            strokeWidth={1.5}
            remaining={outer.window.remainingPercent}
            paceRemaining={outer.window.paceRemainingPercent}
            color={color}
            onBackdrop={onBackdrop}
          />
          {inner ? (
            <ProgressRingArc
              radius={7.75}
              strokeWidth={1.25}
              remaining={inner.window.remainingPercent}
              color={color}
              secondary
              onBackdrop={onBackdrop}
            />
          ) : null}
        </svg>
        <span className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <ProviderInstanceIcon
            driverKind={row.pool.driver}
            displayName={fullLabel}
            indicatorBackground="var(--sidebar)"
            className={dual ? "size-2.5" : "size-3"}
            iconClassName={cn(
              "transition-colors",
              onBackdrop
                ? "text-white/85 group-hover:text-white"
                : "text-sidebar-foreground/80 group-hover:text-sidebar-foreground",
              dual ? "size-2.5" : "size-3",
            )}
          />
        </span>
      </TooltipTrigger>
      <TooltipPopup side="bottom" align="end" sideOffset={8}>
        <div className="flex w-56 flex-col gap-2 py-0.5 text-xs">
          <div className="flex items-baseline justify-between gap-2">
            <span className="font-medium text-foreground">{fullLabel}</span>
            {accounts > 1 ? (
              <span className="text-2xs text-muted-foreground tabular-nums">
                {gt`${{ accounts }} accounts`}
              </span>
            ) : null}
          </div>
          <div className="flex flex-col gap-2">
            {row.allWindows.map((window) => (
              <WindowTooltipDetail
                key={`${window.kind}:${window.id}`}
                window={window}
                color={color}
                now={now}
                ringRole={ringRoleForWindow(window, row.meters)}
              />
            ))}
          </div>
          <span className="border-t border-border/50 pt-1.5 text-2xs text-muted-foreground/80">
            {gt`Open usage`}
          </span>
        </div>
      </TooltipPopup>
    </Tooltip>
  );
}

export const SidebarProviderLimits = memo(function SidebarProviderLimits({
  onBackdrop = false,
}: {
  readonly onBackdrop?: boolean;
}) {
  const navigate = useNavigate();
  const gt = useGT();
  const m = useMessages();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const presentations = useAtomValue(environmentPresentations.presentationsWithProvidersAtom);
  const refreshProviders = useAtomCommand(serverEnvironment.refreshProviders, {
    reportFailure: false,
  });
  const now = Date.parse(`${useNowMinute()}:00Z`);

  const connectedEnvironments = [...presentations].filter(
    ([, presentation]) =>
      presentation.connection.phase === "connected" && presentation.serverConfig !== null,
  );
  const connectedKey = environmentIdsKey(
    connectedEnvironments.map(([environmentId]) => environmentId),
  );

  const refreshConnected = useEffectEvent(() => {
    void settlePromise(() =>
      Promise.all(
        connectedEnvironments.map(([environmentId]) =>
          refreshUsageLimits(
            environmentId,
            () =>
              refreshProviders({
                environmentId,
                input: { limitsOnly: true, fresh: false },
              }),
            true,
          ),
        ),
      ),
    );
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- refreshes live provider limits on connect, visibility return, and 5-minute intervals
  useEffect(() => {
    if (!connectedKey) return;
    refreshConnected();
    const interval = globalThis.setInterval(() => {
      if (globalThis.document?.visibilityState === "visible") {
        refreshConnected();
      }
    }, LIVE_REFRESH_INTERVAL_MS);
    const onVisibilityChange = () => {
      if (globalThis.document?.visibilityState === "visible") {
        refreshConnected();
      }
    };
    globalThis.document?.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      globalThis.clearInterval(interval);
      globalThis.document?.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [connectedKey]);

  const pools = collectLimitPools(collectLimitAccounts(presentations), now);
  const rows = buildSidebarProviderLimitRows(pools, m);
  if (rows.length === 0) return null;

  const handleOpenUsage = () => {
    const current = readUsagePagePreferences();
    if (current.metric !== "limits") {
      saveUsagePagePreferences({ ...current, metric: "limits" });
    }
    if (isMobile) {
      setOpenMobile(false);
    }
    void navigate({ to: "/usage" });
  };

  return (
    <div
      data-sidebar-provider-limits
      aria-label={gt`Provider limits`}
      className="relative z-10 ml-auto flex shrink-0 items-center gap-0.5 [-webkit-app-region:no-drag]"
    >
      {rows.map((row) => (
        <ProviderLimitRing
          key={row.pool.driver}
          row={row}
          now={now}
          onBackdrop={onBackdrop}
          onOpenUsage={handleOpenUsage}
        />
      ))}
    </div>
  );
});

/** Compact sidebar footer warning pill surfaced only when a provider hits <= 20% remaining quota. */
export const SidebarUsageLimitWarning = memo(function SidebarUsageLimitWarning() {
  const navigate = useNavigate();
  const gt = useGT();
  const m = useMessages();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const presentations = useAtomValue(environmentPresentations.presentationsWithProvidersAtom);
  const now = Date.parse(`${useNowMinute()}:00Z`);

  const pools = collectLimitPools(collectLimitAccounts(presentations), now);
  const rows = buildSidebarProviderLimitRows(pools, m);
  const urgent = selectMostUrgentLimitWarning(rows);
  if (urgent === null) return null;

  const fullLabel = providerClients.get(urgent.driver)?.label ?? String(urgent.driver);
  const next = nextPoolReset(urgent.window, now);
  const resetDuration = next ? formatDuration(next.at - now, m) : null;
  const isError = urgent.tone === "error";

  const handleOpenUsage = () => {
    const current = readUsagePagePreferences();
    if (current.metric !== "limits") {
      saveUsagePagePreferences({ ...current, metric: "limits" });
    }
    if (isMobile) {
      setOpenMobile(false);
    }
    void navigate({ to: "/usage" });
  };

  return (
    <button
      type="button"
      data-sidebar-usage-limit-warning
      onClick={handleOpenUsage}
      className={cn(
        "flex w-full cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left text-2xs transition-colors outline-hidden ring-ring focus-visible:ring-2 focus-visible:ring-inset",
        isError
          ? "border-error/40 bg-error/12 text-error-foreground hover:bg-error/18"
          : "border-warning/35 bg-warning/12 text-warning-foreground hover:bg-warning/18",
      )}
    >
      <ProviderInstanceIcon
        driverKind={urgent.driver}
        displayName={fullLabel}
        size="compact"
        iconClassName="size-3.5 shrink-0"
      />
      <span className="min-w-0 flex-1 truncate font-medium">
        {`${fullLabel} · ${urgent.shortLabel}`}
      </span>
      <span className="shrink-0 font-mono text-3xs tabular-nums">
        {resetDuration
          ? gt`${{ remaining: urgent.window.remainingPercent }}% · ${{ duration: resetDuration }}`
          : gt`${{ remaining: urgent.window.remainingPercent }}% left`}
      </span>
    </button>
  );
});

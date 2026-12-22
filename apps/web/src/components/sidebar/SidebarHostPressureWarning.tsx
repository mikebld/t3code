import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  canHideHostPressureUntilClear,
  type HostPressureHide,
  HostPressureDismissals,
  hideHostPressure,
  macOSMemoryMessage,
  shownHostPressureKinds,
} from "@t3tools/client-runtime/host-pressure-dismissals";
import {
  type EnvironmentId,
  HOST_PRESSURE_KINDS,
  type HostPressure,
  type HostPressureAgent,
  type HostPressureKind,
  hostPressureRanking,
} from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT, useMessages, plural, part } from "gt-react";
import {
  ActivityIcon,
  CalendarClockIcon,
  CircleCheckIcon,
  ClockIcon,
  CpuIcon,
  HardDriveIcon,
  MemoryStickIcon,
  TriangleAlertIcon,
  XIcon,
} from "lucide-react";
import { memo, useId } from "react";

import { useLocalStorage } from "../../hooks/useLocalStorage";
import { useNowMinute } from "../../hooks/useNowMinute";
import { formatBytes } from "../../lib/formatBytes";
import { useServerConfigs, useQuietThreadShell } from "../../state/entities";
import { environmentHostPressureAtom, environmentPresentations } from "../../state/presentation";
import { buildThreadRouteParams } from "../../threadRoutes";
import { useForceStopThread } from "../chat/useForceStopThread";
import { Button, InlineButton } from "../ui/button";
import { Popover, PopoverPopup, PopoverTitle, PopoverTrigger } from "../ui/popover";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import {
  type HostPressureIconKind,
  summarizeSingleMachinePressure,
} from "./SidebarHostPressureWarning.logic";

type GT = ReturnType<typeof useGT>;
type Strained = {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly pressure: HostPressure;
  /** Severe kinds this device has not hidden, most actionable first. */
  readonly kinds: ReadonlyArray<HostPressureKind>;
};

const DISMISSALS_KEY = "t3code:host-pressure-dismissals";

/** Only severe pressure earns a warning: a machine that is merely busy is working as intended. */
export const SidebarHostPressureWarning = memo(function SidebarHostPressureWarning() {
  const gt = useGT();
  const dismissLabelId = useId();
  const configs = useServerConfigs();
  const pressures = useAtomValue(environmentHostPressureAtom);
  const presentations = useAtomValue(environmentPresentations.presentationsAtom);
  const [dismissals, setDismissals] = useLocalStorage(DISMISSALS_KEY, [], HostPressureDismissals);
  // A timed hide ends on the minute it is due.
  const now = Date.parse(`${useNowMinute()}:00Z`);
  const strained = [...configs].flatMap(([environmentId, config]): ReadonlyArray<Strained> => {
    const pressure = pressures.get(environmentId);
    // A disconnected machine's last sample is stale, not a current warning.
    const connected = presentations.get(environmentId)?.connection.phase === "connected";
    if (!connected || pressure === undefined) return [];
    const kinds = shownHostPressureKinds(dismissals, { environmentId, pressure }, now);
    return kinds.length > 0
      ? [{ environmentId, label: config.environment.label, pressure, kinds }]
      : [];
  });
  const only = strained.length === 1 ? strained[0]! : null;
  const singleSummary =
    only === null ? null : summarizeSingleMachinePressure(only.kinds, only.pressure);
  const topCulpritThreadRef =
    only !== null && singleSummary?.topCulprit?.threadId != null
      ? scopeThreadRef(only.environmentId, singleSummary.topCulprit.threadId)
      : null;
  const topCulpritThread = useQuietThreadShell(topCulpritThreadRef);

  if (strained.length === 0) return null;

  // One notice however many machines are strained, so the sidebar never fills with warnings.
  const cardTitle = only === null ? machinesTitle(gt, strained) : only.label;
  const iconKind: HostPressureIconKind = singleSummary?.iconKind ?? "mixed";
  const allMultiKinds =
    only === null
      ? HOST_PRESSURE_KINDS.filter((kind) => strained.some((entry) => entry.kinds.includes(kind)))
      : [];
  const badgeKinds = singleSummary ? singleSummary.visibleBadgeKinds : allMultiKinds.slice(0, 2);
  const overflowBadgeCount = singleSummary
    ? singleSummary.overflowBadgeCount
    : Math.max(0, allMultiKinds.length - badgeKinds.length);
  const reasonLine =
    only !== null && singleSummary !== null
      ? singleMachineReasonLine({
          gt,
          kinds: only.kinds,
          pressure: only.pressure,
          topCulprit: singleSummary.topCulprit,
          rankedBy: singleSummary.rankedBy,
          topCulpritThreadTitle: topCulpritThread?.title ?? null,
        })
      : strained
          .map((entry) => {
            const labels = entry.kinds.map((kind) => kindBadgeLabel(gt, kind)).join(", ");
            return `${entry.label} (${labels})`;
          })
          .join(" · ");
  const tooltipLabel = `${cardTitle} · ${reasonLine}`;

  // The click time, not the minute tick, so an hour is a full hour.
  const hide = (choice: HostPressureHide) =>
    setDismissals((current) => hideHostPressure(current, strained, choice, Date.now()));
  const canHideUntilClear = canHideHostPressureUntilClear(strained);
  return (
    <Popover>
      <div className="group/host-pressure relative mx-(--sidebar-row-content-inset) shrink-0">
        <SharedTooltipTrigger
          render={
            <PopoverTrigger
              render={
                <button
                  type="button"
                  data-host-pressure={strained.map((entry) => entry.environmentId).join(" ")}
                  className="flex w-full min-w-0 cursor-pointer items-start gap-2.5 overflow-hidden rounded-xl border border-warning/25 bg-sidebar-control-surface/90 bg-linear-to-r from-warning/10 via-warning/4 to-transparent px-2.5 py-2 text-left shadow-xs/5 backdrop-blur-xs transition-colors outline-hidden hover:border-warning/40 hover:from-warning/16 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                />
              }
            />
          }
          label={tooltipLabel}
          align="start"
        >
          <span
            aria-hidden="true"
            className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-md bg-warning/14 text-warning ring-1 ring-inset ring-warning/25"
          >
            <HostPressureIcon kind={iconKind} className="size-3.5" />
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="flex min-w-0 items-center gap-1.5 pr-5">
              <span className="min-w-0 truncate text-xs leading-4 font-medium text-sidebar-foreground">
                {cardTitle}
              </span>
              {badgeKinds.map((kind) => (
                <span
                  key={kind}
                  className="shrink-0 rounded-sm bg-warning/14 px-1.5 py-0.5 text-3xs leading-none font-medium text-warning-foreground ring-1 ring-inset ring-warning/25"
                >
                  {kindBadgeLabel(gt, kind)}
                </span>
              ))}
              {overflowBadgeCount > 0 ? (
                <span className="shrink-0 text-3xs leading-none text-muted-foreground tabular-nums">
                  {`+${overflowBadgeCount}`}
                </span>
              ) : null}
            </span>
            <span className="min-w-0 truncate text-2xs leading-tight text-muted-foreground">
              {reasonLine}
            </span>
          </span>
        </SharedTooltipTrigger>
        {/* Same default as mobile's swipe; the popover still offers every duration. */}
        <span className="absolute top-1.5 right-1.5 flex items-center opacity-0 transition-opacity focus-within:opacity-100 group-hover/host-pressure:opacity-100 pointer-coarse:opacity-100">
          <Button
            variant="ghost-warning"
            size="icon-tiny"
            aria-label={gt`Dismiss notice`}
            onClick={() => hide(canHideUntilClear ? "untilClear" : "hour")}
          >
            <XIcon className="size-3" />
          </Button>
        </span>
      </div>
      <PopoverPopup side="top" align="start" padding="compact" width="md">
        {only === null ? (
          <MachinesDetails strained={strained} />
        ) : (
          <>
            <KindExplanations
              kinds={only.kinds}
              pressure={only.pressure}
              machineName={only.label}
            />
            <AgentList environmentId={only.environmentId} pressure={only.pressure} />
          </>
        )}
        <div
          role="group"
          aria-labelledby={dismissLabelId}
          className="mt-3 border-t border-border/60 pt-2"
        >
          <p id={dismissLabelId} className="text-xs text-muted-foreground">
            <T>Dismiss notice</T>
          </p>
          <div className="-mx-2 mt-1 flex flex-col">
            {canHideUntilClear ? (
              <Button variant="ghost" size="compact" onClick={() => hide("untilClear")}>
                <CircleCheckIcon />
                <span className="me-auto">
                  <T>Until it clears</T>
                </span>
              </Button>
            ) : null}
            <Button variant="ghost" size="compact" onClick={() => hide("hour")}>
              <ClockIcon />
              <span className="me-auto">
                <T>For 1 hour</T>
              </span>
            </Button>
            <Button variant="ghost" size="compact" onClick={() => hide("tomorrow")}>
              <CalendarClockIcon />
              <span className="me-auto">
                <T>Until tomorrow</T>
              </span>
            </Button>
          </div>
        </div>
      </PopoverPopup>
    </Popover>
  );
});

function HostPressureIcon(props: {
  readonly kind: HostPressureIconKind;
  readonly className?: string;
}) {
  switch (props.kind) {
    case "memory":
      return <MemoryStickIcon className={props.className} />;
    case "disk":
      return <HardDriveIcon className={props.className} />;
    case "cpu":
      return <CpuIcon className={props.className} />;
    case "io":
      return <ActivityIcon className={props.className} />;
    case "mixed":
      return <TriangleAlertIcon className={props.className} />;
  }
}

function kindBadgeLabel(gt: GT, kind: HostPressureKind): string {
  switch (kind) {
    case "memory":
      return gt`Memory`;
    case "disk":
      return gt`Disk`;
    case "cpu":
      return gt`CPU`;
    case "io":
      return gt`Disk I/O`;
  }
}

function kindShortReason(gt: GT, kind: HostPressureKind, pressure: HostPressure | null): string {
  switch (kind) {
    case "memory":
      return gt`Low memory`;
    case "disk":
      return pressure?.diskFreeBytes != null
        ? gt`${{ free: formatBytes(pressure.diskFreeBytes) }} free`
        : gt`Almost out of disk space`;
    case "cpu":
      return gt`CPU saturated`;
    case "io":
      return gt`Heavy disk I/O`;
  }
}

function kindStandaloneReason(gt: GT, kind: HostPressureKind, pressure: HostPressure): string {
  switch (kind) {
    case "memory":
      return gt`System running low on memory`;
    case "disk":
      return pressure.diskFreeBytes !== null
        ? gt`${{ free: formatBytes(pressure.diskFreeBytes) }} free · remove old worktrees`
        : gt`Almost out of disk space`;
    case "cpu":
      return gt`High CPU load · tasks waiting for cores`;
    case "io":
      return gt`Heavy disk reads and writes`;
  }
}

function singleMachineReasonLine(args: {
  readonly gt: GT;
  readonly kinds: ReadonlyArray<HostPressureKind>;
  readonly pressure: HostPressure;
  readonly topCulprit: HostPressureAgent | null;
  readonly rankedBy: "memory" | "cpu";
  readonly topCulpritThreadTitle: string | null;
}): string {
  const { gt, kinds, pressure, topCulprit, rankedBy, topCulpritThreadTitle } = args;
  if (topCulprit !== null) {
    const culpritName =
      topCulpritThreadTitle?.trim() ||
      (topCulprit.threadId === null
        ? gt`${{ agent: topCulprit.agent }} (shared)`
        : topCulprit.agent);
    const usage = hostPressureAgentUsage(gt, topCulprit, rankedBy);
    if (kinds.length === 1) {
      const reason = kindShortReason(gt, kinds[0]!, pressure);
      return `${reason} · ${culpritName} (${usage})`;
    }
    if (kinds.includes("disk") && pressure.diskFreeBytes !== null) {
      return `${gt`${{ free: formatBytes(pressure.diskFreeBytes) }} free`} · ${culpritName} (${usage})`;
    }
    return `${culpritName} (${usage})`;
  }

  if (kinds.length === 1) {
    return kindStandaloneReason(gt, kinds[0]!, pressure);
  }
  return kinds.map((kind) => kindShortReason(gt, kind, pressure)).join(" · ");
}

/** Overload covers both CPU and storage stalls when summarizing multiple machines. */
const titleGroup = (kind: HostPressureKind) => (kind === "io" ? "cpu" : kind);

function machinesTitle(gt: GT, strained: ReadonlyArray<Strained>): string {
  const count = strained.length;
  const groups = new Set(strained.map((entry) => titleGroup(entry.kinds[0]!)));
  if (groups.size > 1) return gt`${{ count }} machines need attention`;
  switch ([...groups][0]!) {
    case "memory":
      return gt`${{ count }} machines are low on memory`;
    case "disk":
      return gt`${{ count }} machines are almost out of disk space`;
    default:
      return gt`${{ count }} machines are overloaded`;
  }
}

function kindTitle(gt: GT, kind: HostPressureKind, name: string | null): string {
  switch (kind) {
    case "memory":
      return name === null ? gt`Low on memory` : gt`${{ name }} is low on memory`;
    case "disk":
      return name === null
        ? gt`Almost out of disk space`
        : gt`${{ name }} is almost out of disk space`;
    case "cpu":
      return name === null ? gt`CPU overloaded` : gt`${{ name }} CPU overloaded`;
    case "io":
      return name === null ? gt`Disk I/O overloaded` : gt`${{ name }} disk I/O overloaded`;
  }
}

/** Without a single machine's reading, the disk explanation leaves out the free space. */
function kindExplanation(gt: GT, kind: HostPressureKind, pressure: HostPressure | null): string {
  switch (kind) {
    case "memory":
      return gt`Agents keep waiting while the system frees up memory, so they may stop responding. Stopping the largest agent helps the rest.`;
    case "disk":
      return pressure === null || pressure.diskFreeBytes === null
        ? gt`Agents fail once the disk is full. Remove worktrees you no longer need.`
        : gt`${{ free: formatBytes(pressure.diskFreeBytes) }} left where T3 Code keeps its data and worktrees. Agents fail once it is full. Remove worktrees you no longer need.`;
    case "cpu":
      return gt`Work waits for a free CPU most of the time, so agents and builds run slowly.`;
    case "io":
      return gt`Work waits on disk reads and writes most of the time, so agents run slowly.`;
  }
}

function KindExplanations(props: {
  readonly kinds: ReadonlyArray<HostPressureKind>;
  readonly pressure: HostPressure | null;
  readonly machineName: string | null;
}) {
  const gt = useGT();
  const m = useMessages();
  return props.kinds.map((kind, index) => (
    <div key={kind} className={index === 0 ? undefined : "mt-3"}>
      <div className="flex items-center gap-2">
        <span
          aria-hidden="true"
          className="flex size-5 shrink-0 items-center justify-center rounded-md bg-warning/14 text-warning ring-1 ring-inset ring-warning/25"
        >
          <HostPressureIcon kind={kind} className="size-3" />
        </span>
        <PopoverTitle>
          <span className="wrap-anywhere">{kindTitle(gt, kind, props.machineName)}</span>
        </PopoverTitle>
      </div>
      <p className="mt-1.5 max-w-64 text-2xs leading-relaxed text-muted-foreground">
        {kind === "memory" && props.pressure?.macOSMemory
          ? m(macOSMemoryMessage(props.pressure.macOSMemory, formatBytes))
          : kindExplanation(gt, kind, props.pressure)}
      </p>
    </div>
  ));
}

/** Each problem is explained once; each machine then lists its own problems and agents. */
function MachinesDetails(props: { readonly strained: ReadonlyArray<Strained> }) {
  const gt = useGT();
  const m = useMessages();
  const kinds = HOST_PRESSURE_KINDS.filter((kind) =>
    props.strained.some((entry) => entry.kinds.includes(kind)),
  );
  return (
    <>
      <KindExplanations kinds={kinds} pressure={null} machineName={null} />
      {props.strained.map((entry) => (
        <section key={entry.environmentId} className="mt-3 border-t border-border/60 pt-2">
          <div className="flex items-center gap-1.5">
            <p className="min-w-0 truncate text-xs font-medium">{entry.label}</p>
            {entry.kinds.map((kind) => (
              <span
                key={kind}
                className="shrink-0 rounded-sm bg-warning/14 px-1.5 py-0.5 text-3xs leading-none font-medium text-warning-foreground ring-1 ring-inset ring-warning/25"
              >
                {kindBadgeLabel(gt, kind)}
              </span>
            ))}
          </div>
          {entry.kinds.includes("memory") && entry.pressure.macOSMemory ? (
            <p className="mt-1 text-2xs text-muted-foreground">
              {m(macOSMemoryMessage(entry.pressure.macOSMemory, formatBytes))}
            </p>
          ) : null}
          <AgentList environmentId={entry.environmentId} pressure={entry.pressure} />
        </section>
      ))}
    </>
  );
}

function AgentList(props: {
  readonly environmentId: EnvironmentId;
  readonly pressure: HostPressure;
}) {
  const rankedBy = hostPressureRanking(props.pressure);
  if (props.pressure.heaviestAgents.length === 0) return null;
  return (
    <ul className="mt-2.5 flex flex-col gap-1">
      {props.pressure.heaviestAgents.map((agent, index) => (
        <HostPressureAgentRow
          key={agent.threadId ?? `${agent.agent}:${index}`}
          environmentId={props.environmentId}
          agent={agent}
          rankedBy={rankedBy}
        />
      ))}
    </ul>
  );
}

/** Memory or cores, whichever the server ranked agents by. */
export function hostPressureAgentUsage(
  gt: GT,
  agent: HostPressureAgent,
  rankedBy: "memory" | "cpu",
): string {
  return rankedBy === "memory" || agent.cpuCores === null
    ? formatBytes(agent.memoryBytes)
    : gt`${plural(
        { count: agent.cpuCores },
        {
          one: part`${{ count: agent.cpuCores }} core`,
          other: part`${{ count: agent.cpuCores }} cores`,
        },
      )}`;
}

function HostPressureAgentRow(props: {
  readonly environmentId: EnvironmentId;
  readonly agent: HostPressureAgent;
  readonly rankedBy: "memory" | "cpu";
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const threadId = props.agent.threadId;
  const threadRef = threadId === null ? null : scopeThreadRef(props.environmentId, threadId);
  const thread = useQuietThreadShell(threadRef);
  const forceStop = useForceStopThread(props.environmentId);
  const name =
    thread?.title ??
    (threadId === null ? gt`${{ agent: props.agent.agent }} (shared)` : props.agent.agent);
  return (
    <li className="flex min-w-0 items-center gap-2 rounded-md border border-border/50 bg-muted/35 px-2 py-1 text-xs">
      {threadRef === null ? (
        <span className="min-w-0 flex-1 truncate">{name}</span>
      ) : (
        <span className="min-w-0 flex-1 truncate *:max-w-full">
          <InlineButton
            onClick={() =>
              void navigate({
                to: "/$environmentId/$threadId",
                params: buildThreadRouteParams(threadRef),
              })
            }
          >
            <span className="truncate">{name}</span>
          </InlineButton>
        </span>
      )}
      <span className="shrink-0 text-2xs text-muted-foreground tabular-nums">
        {hostPressureAgentUsage(gt, props.agent, props.rankedBy)}
      </span>
      {threadId !== null && forceStop.canForceStop ? (
        <InlineButton
          tone="muted"
          disabled={forceStop.stoppingThreadId === threadId}
          onClick={() => void forceStop.forceStopThread(threadId)}
        >
          {forceStop.stoppingThreadId === threadId ? <T>Force stopping...</T> : <T>Force stop</T>}
        </InlineButton>
      ) : null}
    </li>
  );
}

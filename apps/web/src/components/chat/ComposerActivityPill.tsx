/*
 * Adapted from refurnish (https://github.com/maria-rcks/refurnish), MIT License.
 * Copyright (c) 2026 T3 Tools Inc.
 * Copyright (c) 2026 maria-rcks
 */
import { threadKey } from "@t3tools/client-runtime/state/entities";
import type { ThreadStructureVisibleTurnItem } from "@t3tools/client-runtime/state/shell";
import { formatSubagentDisplayTitle } from "@t3tools/client-runtime/state/subagent-display";
import {
  promptTitle,
  waitingOnSubagentsLabel,
} from "@t3tools/client-runtime/state/subagentRuntime";
import type { ThreadCheckpointSummary } from "@t3tools/client-runtime/state/thread-checkpoints";
import { turnChanges } from "@t3tools/client-runtime/state/thread-repositories";
import { deriveThreadSubagentsOverview } from "@t3tools/client-runtime/state/thread-subagents";
import { isCompleteTurnItemRow } from "@t3tools/client-runtime/state/threads";
import { turnItemIsWorkspacePreparation } from "@t3tools/client-runtime/state/turn-item-presentation";
import { commandDisplayText } from "@t3tools/client-runtime/work-log/command-label";
import type { EnvironmentId, RunId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useGT, useMessages } from "gt-react";
import {
  ActivityIcon,
  ArrowDownIcon,
  BotIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  CircleAlertIcon,
  FileDiffIcon,
  ShieldIcon,
  TerminalIcon,
} from "lucide-react";
import { type ComponentProps, useEffect, useEffectEvent, useRef, useState } from "react";

import { observeResize } from "~/lib/observeResize";
import { tickTextContent } from "~/lib/tickTextContent";
import { projectedWorkEntry } from "~/session-logic";
import { useHiddenThreadKeys, useQuietThreadVisibleTurnItems } from "~/state/entities";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { Spinner } from "../ui/spinner";
import { AgentElapsed } from "./AgentElapsed";
import { DiffStatLabel } from "./DiffStatLabel";
import { ProviderInstanceIcon } from "./ProviderInstanceIcon";
import { ThreadNow, type ThreadNowItem } from "./ThreadNow";
import { toSubagentElapsedInput } from "./threadSubagentsPanel.logic";
import { formatWorkingTimerNow } from "./TimelineWorkGroupRows.logic";
import { approvalTitle, PendingApprovalCard } from "./TimelinePendingApprovalRow";
import { stepLabel } from "./turnDetailAnnouncement";
import "./ComposerActivityPill.css";

const STEP_DWELL_MS = 1500;
const FINISHED_VISIBLE_MS = 12_000;
const MAX_LISTED_AGENTS = 4;

export interface ComposerActivityPillProps {
  environmentId: EnvironmentId;
  agents: Pick<
    Parameters<typeof deriveThreadSubagentsOverview>[0],
    "currentThreadId" | "projection" | "shells" | "reopenedRemoteTaskIds"
  > | null;
  runId: RunId | null;
  approval: ComponentProps<typeof PendingApprovalCard> | null;
  /** Something that needs you elsewhere, such as a subagent's question. */
  attention: ThreadNowItem | null;
  /** Background work that outlives the turn. */
  work: ThreadNowItem | null;
  startup: string | null;
  working: boolean;
  compacting: boolean;
  startedAt: string | null;
  completedAt: string | null;
  /** The thread whose turn items the pill follows, so tool calls re-render only the pill. */
  threadRef: ScopedThreadRef | null;
  workspaceRoot: string | undefined;
  checkpoints: readonly ThreadCheckpointSummary[];
  onAgents: () => void;
  onChanges: (() => void) | undefined;
  scroll: { summary: string | null; onClick: () => void } | null;
}

/** Sizes the frame to its content, so opening and closing can animate. */
function measurePill(content: HTMLDivElement | null) {
  const frame = content?.parentElement;
  if (!content || !frame) return;
  const measure = () => {
    frame.style.width = `${content.offsetWidth}px`;
    frame.style.height = `${content.offsetHeight}px`;
  };
  measure();
  return observeResize(content, measure);
}

/** Shows a step only once it has lasted, so short tool bursts do not flicker. Keyed by step. */
function SustainedStep({ step, fallback }: { step: string; fallback: string }) {
  const [ready, setReady] = useState(false);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- publish only steps that outlast the dwell time
  useEffect(() => {
    const timer = window.setTimeout(() => setReady(true), STEP_DWELL_MS);
    return () => window.clearTimeout(timer);
  }, []);
  return ready ? step : fallback;
}

function ActivityTime({ start, environmentId }: { start: string; environmentId: EnvironmentId }) {
  const m = useMessages();
  return (
    <span
      data-activity="elapsed"
      className="truncate text-muted-foreground tabular-nums"
      ref={tickTextContent(() => formatWorkingTimerNow(start, environmentId, m), true)}
    />
  );
}

function Diff({ totals }: { totals: ReturnType<typeof turnChanges>["totals"] }) {
  return (
    <DiffStatLabel
      layout="inline"
      className="shrink-0"
      additions={totals.additions}
      deletions={totals.deletions}
    />
  );
}

type AgentRow = ReturnType<typeof deriveThreadSubagentsOverview>["rows"][number];

/**
 * The run's agents and any still active. A hook of its own, reading fields rather than the input
 * object, so React Compiler caches the tree across renders.
 */
function useRunAgents(
  input: ComposerActivityPillProps["agents"],
  runId: RunId | null,
  environmentId: EnvironmentId,
): readonly AgentRow[] {
  const m = useMessages();
  const hidden = useHiddenThreadKeys();
  const currentThreadId = input?.currentThreadId ?? null;
  const projection = input?.projection ?? null;
  const shells = input?.shells;
  const reopenedRemoteTaskIds = input?.reopenedRemoteTaskIds;
  if (currentThreadId === null || !shells) return [];
  return deriveThreadSubagentsOverview({
    currentThreadId,
    projection,
    shells,
    reopenedRemoteTaskIds,
    resolve: m,
    isThreadHidden: (threadId) => hidden.has(threadKey({ environmentId, threadId })),
  }).rows.filter((row) => row.active || (runId !== null && row.subagent?.runId === runId));
}

function AgentRows({
  agents,
  environmentId,
  onOpen,
}: {
  agents: readonly AgentRow[];
  environmentId: EnvironmentId;
  onOpen: () => void;
}) {
  const gt = useGT();
  const overflows = agents.length > MAX_LISTED_AGENTS;
  return (
    <>
      {agents.slice(0, overflows ? MAX_LISTED_AGENTS - 1 : MAX_LISTED_AGENTS).map((row) => {
        const agent = row.subagent;
        return (
          <button key={row.key} type="button" data-activity="row" onClick={onOpen}>
            {agent?.driver ? (
              <ProviderInstanceIcon
                driverKind={agent.driver}
                displayName={agent.driver}
                showBadge={false}
                size="compact"
              />
            ) : (
              <BotIcon />
            )}
            <span className="truncate">
              {formatSubagentDisplayTitle(
                row.workflowGroup?.workflow.workflowName ||
                  row.childShell?.title?.trim() ||
                  agent?.title?.trim() ||
                  (agent?.prompt.trim() && promptTitle(agent.prompt)) ||
                  gt`Subagent`,
              )}
            </span>
            <span className="ms-auto shrink-0 text-2xs text-muted-foreground">
              <AgentElapsed environmentId={environmentId} agent={toSubagentElapsedInput(row)} />
            </span>
            {row.active ? (
              <Spinner size="xs" />
            ) : row.status === "completed" ? (
              <CheckIcon />
            ) : (
              <CircleAlertIcon aria-label={row.status} />
            )}
          </button>
        );
      })}
      {overflows ? (
        <button
          type="button"
          data-activity="row"
          className="text-muted-foreground"
          onClick={onOpen}
        >{gt`View all ${{ count: agents.length }} agents`}</button>
      ) : null}
    </>
  );
}

/**
 * The thread's live state, floating above the composer: what the agent is doing and for how long,
 * an approval that waits for you, what the turn changed, and the way back to the newest message.
 */
export function ComposerActivityPill({
  environmentId,
  agents: agentsInput,
  runId,
  approval,
  attention,
  work,
  startup,
  working,
  compacting,
  startedAt,
  completedAt,
  threadRef,
  workspaceRoot,
  checkpoints,
  onAgents,
  onChanges,
  scroll,
}: ComposerActivityPillProps) {
  const gt = useGT();
  const m = useMessages();
  const items = useQuietThreadVisibleTurnItems(threadRef);
  const agents = useRunAgents(agentsInput, runId, environmentId);
  const runningAgents = agents.filter((row) => row.active).length;
  const busy = working || runningAgents > 0 || attention !== null || work !== null || !!approval;

  const checkpoint = checkpoints.findLast(
    (entry) => entry.runId === runId && entry.status !== "stale",
  );
  const changes = checkpoint ? turnChanges(checkpoint) : null;
  const totals = changes?.totals.count ? changes.totals : null;

  // Only a turn that was watched live reports its result, so opening an old thread stays quiet.
  const [watchedRun, setWatchedRun] = useState<RunId | null>(null);
  if (busy && runId !== null && watchedRun !== runId) setWatchedRun(runId);
  const done =
    !busy &&
    runId !== null &&
    watchedRun === runId &&
    completedAt !== null &&
    (totals !== null || agents.length > 0);

  const current =
    working && runId
      ? items.findLast(({ item }) => item.runId === runId && item.status === "running")
      : undefined;
  const preparing =
    current !== undefined &&
    isCompleteTurnItemRow(current) &&
    turnItemIsWorkspacePreparation(current.item);
  const command =
    current?.item.type === "command_execution" && !preparing && !compacting
      ? commandDisplayText(current.item.input)
      : null;
  const describeStep = (row: ThreadStructureVisibleTurnItem) =>
    isCompleteTurnItemRow(row)
      ? stepLabel(projectedWorkEntry(row, m), workspaceRoot, false, m)
      : null;
  const currentStep = () => {
    if (!working || command || compacting || approval || attention) return null;
    if (!current) return startup;
    if (current.item.type === "subagent" || preparing) return null;
    if (current.item.type === "reasoning") return gt`Thinking`;
    if (current.item.type === "assistant_message") return gt`Writing`;
    return describeStep(current);
  };
  const step = currentStep();
  const taskList = working
    ? items.findLast(({ item }) => item.runId === runId && item.type === "todo_list")
    : undefined;
  const tasks =
    taskList?.item.type === "todo_list" &&
    taskList.item.steps.some((entry) => entry.status !== "completed")
      ? describeStep(taskList)
      : null;

  const key = approval?.approval.requestId ?? attention?.id ?? runId ?? "active";
  const [toggle, setToggle] = useState<{ key: string; open: boolean } | null>(null);
  const waitsForYou = approval !== null || attention !== null;
  const hasDetails =
    waitsForYou ||
    work !== null ||
    step !== null ||
    tasks !== null ||
    command !== null ||
    agents.length > 0 ||
    totals !== null;
  const shown = busy || done;
  const open = shown && hasDetails && (toggle?.key === key ? toggle.open : waitsForYou);

  // Details someone opened close on a press elsewhere. A request stays until it is answered.
  const frameRef = useRef<HTMLDivElement>(null);
  const closesOnOutsidePress = open && !waitsForYou;
  const closeOnOutsidePress = useEffectEvent((event: PointerEvent) => {
    const target = event.target;
    if (!(target instanceof Element) || frameRef.current?.contains(target)) return;
    // The panel's own menus and tooltips render in portals.
    if (target.closest("[data-base-ui-portal]")) return;
    setToggle({ key, open: false });
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- listens for presses outside the open panel
  useEffect(() => {
    const ownerDocument = frameRef.current?.ownerDocument;
    if (!closesOnOutsidePress || !ownerDocument) return;
    ownerDocument.addEventListener("pointerdown", closeOnOutsidePress, true);
    return () => ownerDocument.removeEventListener("pointerdown", closeOnOutsidePress, true);
  }, [closesOnOutsidePress]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the timer retires a finished turn's result
  useEffect(() => {
    if (!done || open) return;
    const timer = window.setTimeout(() => setWatchedRun(null), FINISHED_VISIBLE_MS);
    return () => window.clearTimeout(timer);
  }, [done, open]);

  const fallback =
    runningAgents > 0 && !current ? waitingOnSubagentsLabel(runningAgents, m) : gt`Working`;
  const fileLabel =
    totals?.count === 1 ? gt`1 file changed` : gt`${{ count: totals?.count ?? 0 }} files changed`;
  const agentLabel = agents.length === 1 ? gt`1 agent` : gt`${{ count: agents.length }} agents`;
  const face = () => {
    if (approval) {
      return {
        icon: <ShieldIcon className="text-warning" />,
        label: m(approvalTitle(approval.approval)),
      };
    }
    if (attention) return { icon: attention.icon, label: attention.title };
    if (done) {
      return totals
        ? { icon: <FileDiffIcon />, label: fileLabel }
        : { icon: <BotIcon />, label: agentLabel };
    }
    const icon = <Spinner size="sm" tone="muted" />;
    if (compacting) return { icon, label: gt`Compacting context` };
    if (!working && work) return { icon: work.icon, label: work.title };
    if (step && !open) {
      return {
        icon,
        label: <SustainedStep key={`${runId}:${step}`} step={step} fallback={fallback} />,
      };
    }
    return { icon, label: fallback };
  };
  const { icon, label } = face();

  const scrollTitle = [gt`Scroll to end`, scroll?.summary].filter(Boolean).join(" · ");
  const visible = shown || scroll !== null;
  return (
    <div data-activity="anchor" data-reserve-space={shown || undefined}>
      <div ref={frameRef} data-activity="frame" data-expanded={open} inert={!visible}>
        <div
          ref={measurePill}
          data-activity="inner"
          data-wide={waitsForYou || command !== null || work !== null || undefined}
          data-expanded={open}
        >
          {open && approval ? (
            <div data-activity="question">
              <PendingApprovalCard {...approval} embedded />
            </div>
          ) : null}
          {open && !approval ? (
            <div data-activity="details">
              <ThreadNow attention={attention} work={work} goal={null} />
              {[...new Set([tasks, step])].map((line) =>
                line ? (
                  <div key={line} data-activity="command">
                    <ActivityIcon aria-hidden />
                    <span className="truncate">{line}</span>
                  </div>
                ) : null,
              )}
              {command ? (
                <div data-activity="command">
                  <TerminalIcon aria-hidden />
                  <SharedTooltipTrigger
                    render={
                      <code dir="ltr" className="truncate">
                        {command}
                      </code>
                    }
                    label={
                      <code className="line-clamp-6 whitespace-pre-wrap wrap-anywhere">
                        {command}
                      </code>
                    }
                  />
                </div>
              ) : null}
              {totals ? (
                <button type="button" data-activity="row" disabled={!onChanges} onClick={onChanges}>
                  <FileDiffIcon />
                  <span className="truncate">
                    {totals.count === 1 ? (changes?.rootFiles[0]?.path ?? fileLabel) : fileLabel}
                  </span>
                  <span className="ms-auto">
                    <Diff totals={totals} />
                  </span>
                </button>
              ) : null}
              <AgentRows agents={agents} environmentId={environmentId} onOpen={onAgents} />
            </div>
          ) : null}
          <div data-activity="summary" data-paired={(shown && scroll !== null) || undefined}>
            {shown ? (
              <button
                type="button"
                data-activity="main"
                disabled={!hasDetails}
                aria-expanded={hasDetails ? open : undefined}
                onClick={() => setToggle({ key, open: !open })}
              >
                {icon}
                <span aria-live={waitsForYou ? "polite" : undefined} className="max-w-72 truncate">
                  {label}
                </span>
                {done && totals ? <Diff totals={totals} /> : null}
                {working && startedAt && !waitsForYou ? (
                  <ActivityTime start={startedAt} environmentId={environmentId} />
                ) : null}
                {waitsForYou ? (
                  open ? (
                    <ChevronDownIcon aria-hidden className="text-muted-foreground" />
                  ) : (
                    <ChevronUpIcon aria-hidden className="text-muted-foreground" />
                  )
                ) : null}
              </button>
            ) : (
              <button
                type="button"
                data-activity="main"
                disabled={!scroll}
                onPointerDown={(event) => event.preventDefault()}
                onClick={scroll?.onClick}
              >
                <ChevronDownIcon />
                <span className="truncate">{scrollTitle}</span>
              </button>
            )}
          </div>
        </div>
        {shown ? (
          <button
            type="button"
            data-activity="arrow"
            aria-label={scrollTitle}
            aria-hidden={!scroll}
            disabled={!scroll}
            onPointerDown={(event) => event.preventDefault()}
            onClick={scroll?.onClick}
          >
            <ArrowDownIcon />
          </button>
        ) : null}
      </div>
    </div>
  );
}

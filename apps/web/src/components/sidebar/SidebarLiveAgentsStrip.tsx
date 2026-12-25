import { useAtomValue } from "@effect/atom-react";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/models";
import { PUSH_HOOKS_APPROVAL_QUESTION } from "@t3tools/client-runtime/state/thread-requests";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { formatModelSlugName } from "@t3tools/shared/model";
import { useGT, useMessages } from "gt-react";
import {
  BellDotIcon,
  BotIcon,
  CheckCheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  ChevronUpIcon,
  Columns2Icon,
  MessageCircleQuestionIcon,
  SendHorizontalIcon,
  ShieldAlertIcon,
} from "lucide-react";
import {
  memo,
  useEffect,
  useEffectEvent,
  useState,
  type MouseEvent as ReactMouseEvent,
  type RefObject,
} from "react";

import { isCommandPaletteOpen } from "../../commandPaletteBus";
import { cn, isMacPlatform } from "../../lib/utils";
import { isModelPickerOpen } from "../../modelPickerVisibility";
import { useSplitThreadState } from "../../splitThreadStore";
import { useEnvironmentScope } from "../../state/session";
import { environmentThreadDetails, threadEnvironment } from "../../state/threads";
import { useAtomCommand } from "../../state/use-atom-command";
import { ApprovalText } from "../chat/ApprovalText";
import { ComposerPendingApprovalActions } from "../chat/ComposerPendingApprovalActions";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { getTriggerDisplayModelName } from "../chat/providerIconUtils";
import { ProjectFavicon } from "../ProjectFavicon";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import {
  formatCompactTokenCount,
  type LiveThreadMeterMetrics,
  type ThreadContextWindowUsage,
} from "./agentOutputMeter.logic";
import { useAgentOutputMeter } from "./agentOutputMeterStore";
import { markAllUnseenCompletionsRead, useUnreadExpiredBefore } from "./unreadExpiryStore";
import { ThreadPrefetchButton } from "./ThreadPrefetchButton";
import {
  buildLiveAgentsModel,
  pickNextAttentionTarget,
  resolveLiveStripAutoMinimized,
  selectAttentionQueue,
  type LiveAgentPriority,
  type LiveSubagentItem,
} from "./SidebarLiveAgentsStrip.logic";
import type { SidebarProviderEntry } from "./SidebarThreadRow";

function priorityBadgeStyle(priority: LiveAgentPriority): {
  readonly dotClass: string;
  readonly textClass: string;
  readonly pulse: boolean;
} {
  switch (priority) {
    case "approval":
      return {
        dotClass: "bg-warning",
        textClass: "text-warning-foreground",
        pulse: false,
      };
    case "input":
      return {
        dotClass: "bg-primary",
        textClass: "text-primary",
        pulse: false,
      };
    case "working":
      return {
        dotClass: "bg-info",
        textClass: "text-info-foreground",
        pulse: true,
      };
  }
}

interface ResolvedLiveModelInfo {
  readonly providerEntry: SidebarProviderEntry | null;
  readonly label: string | null;
}

function resolveThreadModelInfo(
  thread: EnvironmentThreadShell,
  providerEntriesByEnvironment: ReadonlyMap<string, ReadonlyMap<string, SidebarProviderEntry>>,
): ResolvedLiveModelInfo {
  const envProviders = providerEntriesByEnvironment.get(thread.environmentId);
  const instanceId = thread.runtime?.providerInstanceId ?? thread.modelSelection.instanceId;
  const providerEntry = envProviders?.get(instanceId) ?? null;
  const selectedModel = providerEntry?.models.find(
    (model) => model.slug === thread.modelSelection.model,
  );
  const label = selectedModel
    ? getTriggerDisplayModelName(selectedModel, providerEntry?.driverKind)
    : formatModelSlugName(thread.modelSelection.model);

  return {
    providerEntry,
    label: label.trim() || null,
  };
}

function resolveSubagentModelInfo(
  sub: LiveSubagentItem,
  providerEntriesByEnvironment: ReadonlyMap<string, ReadonlyMap<string, SidebarProviderEntry>>,
): ResolvedLiveModelInfo {
  if (sub.thread !== null) {
    return resolveThreadModelInfo(sub.thread, providerEntriesByEnvironment);
  }
  const envProviders = providerEntriesByEnvironment.get(sub.targetThread.environmentId);
  if (sub.providerInstanceId !== null) {
    const taskProvider = envProviders?.get(sub.providerInstanceId) ?? null;
    const parentInstanceId =
      sub.targetThread.runtime?.providerInstanceId ?? sub.targetThread.modelSelection.instanceId;
    if (taskProvider !== null && sub.providerInstanceId !== parentInstanceId) {
      return {
        providerEntry: taskProvider,
        label: taskProvider.displayName,
      };
    }
  }
  return resolveThreadModelInfo(sub.targetThread, providerEntriesByEnvironment);
}

function LiveModelMeta({
  info,
  contextWindow,
  currentActivity,
}: {
  readonly info: ResolvedLiveModelInfo;
  readonly contextWindow: ThreadContextWindowUsage | null;
  readonly currentActivity?: string | null;
}) {
  if (
    info.providerEntry === null &&
    info.label === null &&
    contextWindow === null &&
    !currentActivity
  ) {
    return null;
  }
  const showContextBadge = contextWindow !== null && contextWindow.usedPercentage >= 65;
  return (
    <span className="flex min-w-0 flex-col gap-0.5">
      {info.providerEntry !== null || info.label !== null || showContextBadge ? (
        <span className="flex min-w-0 items-center gap-1 text-3xs leading-tight text-muted-foreground/80">
          {info.providerEntry ? (
            <ProviderInstanceIcon
              driverKind={info.providerEntry.driverKind}
              displayName={info.providerEntry.displayName}
              accentColor={info.providerEntry.accentColor}
              acpRegistryAgentId={info.providerEntry.acpRegistryAgentId}
              acpRegistryIconUrl={info.providerEntry.acpRegistryIconUrl}
              size="compact"
              iconClassName="size-2.5 opacity-80"
            />
          ) : null}
          {info.label ? <span className="min-w-0 truncate">{info.label}</span> : null}
          {showContextBadge ? (
            <span
              className={cn(
                "shrink-0 tabular-nums",
                contextWindow.usedPercentage >= 90
                  ? "font-medium text-error-foreground"
                  : contextWindow.usedPercentage >= 75
                    ? "font-medium text-warning-foreground"
                    : "text-muted-foreground/75",
              )}
            >
              {`${contextWindow.usedPercentage}%`}
            </span>
          ) : null}
        </span>
      ) : null}
      {currentActivity ? (
        <span className="min-w-0 truncate font-mono text-3xs leading-tight text-muted-foreground/70">
          {currentActivity}
        </span>
      ) : null}
    </span>
  );
}

function ContextFillHairline({
  contextWindow,
}: {
  readonly contextWindow: ThreadContextWindowUsage | null;
}) {
  if (contextWindow === null || contextWindow.usedPercentage <= 0) return null;
  const barTone =
    contextWindow.usedPercentage >= 90
      ? "bg-error/85"
      : contextWindow.usedPercentage >= 75
        ? "bg-warning/80"
        : "bg-muted-foreground/30";
  return (
    <span
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-0 bottom-0 h-0.5 bg-sidebar-border/25"
    >
      <span
        className={cn("block h-full transition-[width] duration-300", barTone)}
        style={{ width: `${contextWindow.usedPercentage}%` }}
      />
    </span>
  );
}

const InlineLiveApprovalTray = memo(function InlineLiveApprovalTray({
  threadRef,
  nested = false,
}: {
  readonly threadRef: ScopedThreadRef;
  readonly nested?: boolean;
}) {
  const gt = useGT();
  const messages = useMessages();
  const pending = useAtomValue(environmentThreadDetails.pendingRequestsAtom(threadRef));
  const canRespond = useEnvironmentScope(threadRef.environmentId, AuthOrchestrationOperateScope);
  const respond = useAtomCommand(threadEnvironment.respondToApproval, { reportFailure: false });
  const [respondingId, setRespondingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const approvals = pending?.approvals ?? [];
  const first = approvals[0] ?? null;
  if (first === null) return null;

  const extraCount = approvals.length - 1;
  return (
    <div
      data-sidebar-live-inline-approval
      className={cn(
        "border-t border-warning/25 bg-warning/8 py-1.5 pr-2.5 text-3xs",
        nested ? "pl-6" : "pl-2.5",
      )}
    >
      <div className="flex items-start gap-1.5">
        <ShieldAlertIcon aria-hidden="true" className="mt-0.5 size-3 shrink-0 text-warning" />
        <div className="min-w-0 flex-1">
          <div className="line-clamp-2 text-2xs leading-snug text-sidebar-foreground/90">
            {first.pushHooks ? (
              messages(PUSH_HOOKS_APPROVAL_QUESTION)
            ) : (
              <ApprovalText text={first.detail || first.reason || first.requestKind} />
            )}
          </div>
          {first.responseCapability === "live" ? (
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <ComposerPendingApprovalActions
                environmentId={threadRef.environmentId}
                requestId={first.requestId}
                isResponding={respondingId === first.requestId}
                canRespond
                disabled={!canRespond}
                options={first.options}
                onRespondToApproval={async (requestId, decision) => {
                  if (!canRespond || respondingId !== null) return;
                  setRespondingId(requestId);
                  setError(null);
                  const result = await respond({
                    environmentId: threadRef.environmentId,
                    input: { threadId: threadRef.threadId, requestId, decision },
                  });
                  if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
                    const failure = squashAtomCommandFailure(result);
                    setError(
                      failure instanceof Error
                        ? failure.message
                        : gt`Failed to submit approval decision.`,
                    );
                  }
                  setRespondingId(null);
                  return result;
                }}
              />
              {extraCount > 0 ? (
                <span className="text-3xs text-muted-foreground tabular-nums">
                  {gt`+${{ count: extraCount }} more`}
                </span>
              ) : null}
            </div>
          ) : (
            <p className="mt-1 text-3xs text-warning-foreground">
              {gt`Open thread to restart or respond.`}
            </p>
          )}
          {error !== null ? (
            <p role="alert" className="mt-1 text-3xs text-destructive">
              {error}
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
});

const InlineLiveUserInputTray = memo(function InlineLiveUserInputTray({
  threadRef,
  nested = false,
}: {
  readonly threadRef: ScopedThreadRef;
  readonly nested?: boolean;
}) {
  const gt = useGT();
  const pending = useAtomValue(environmentThreadDetails.pendingRequestsAtom(threadRef));
  const canRespond = useEnvironmentScope(threadRef.environmentId, AuthOrchestrationOperateScope);
  const respond = useAtomCommand(threadEnvironment.respondToUserInput, { reportFailure: false });
  const [questionIndex, setQuestionIndex] = useState(0);
  const [draftAnswers, setDraftAnswers] = useState<Record<string, string | string[]>>({});
  const [customText, setCustomText] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const first = pending?.userInputs[0] ?? null;
  if (first === null) return null;

  const isResumable = first.responseCapability !== "not_resumable";
  const clampedIndex = Math.min(questionIndex, Math.max(0, first.questions.length - 1));
  const question = first.questions[clampedIndex] ?? null;
  if (question === null) return null;

  const isLastQuestion = clampedIndex >= first.questions.length - 1;
  const isMulti = question.multiSelect === true;
  const currentMultiValues = Array.isArray(draftAnswers[question.id])
    ? (draftAnswers[question.id] as string[])
    : [];

  const submitAnswers = async (finalAnswers: Record<string, unknown>) => {
    if (!canRespond || submitting || !isResumable) return;
    setSubmitting(true);
    setError(null);
    const result = await respond({
      environmentId: threadRef.environmentId,
      input: {
        threadId: threadRef.threadId,
        requestId: first.requestId,
        answers: finalAnswers,
      },
    });
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      const failure = squashAtomCommandFailure(result);
      setError(failure instanceof Error ? failure.message : gt`Failed to submit answer.`);
    }
    setSubmitting(false);
  };

  const handleOptionClick = (optionValue: string) => {
    if (!canRespond || submitting || !isResumable) return;
    if (isMulti) {
      const exists = currentMultiValues.includes(optionValue);
      const next = exists
        ? currentMultiValues.filter((entry) => entry !== optionValue)
        : [...currentMultiValues, optionValue];
      setDraftAnswers((prev) => ({ ...prev, [question.id]: next }));
      return;
    }
    const nextAnswers = { ...draftAnswers, [question.id]: optionValue };
    setDraftAnswers(nextAnswers);
    if (isLastQuestion) {
      void submitAnswers(nextAnswers);
    } else {
      setQuestionIndex(clampedIndex + 1);
      setCustomText("");
    }
  };

  const handleSubmitStep = () => {
    if (!canRespond || submitting || !isResumable) return;
    const trimmed = customText.trim();
    const answerValue =
      isMulti && currentMultiValues.length > 0
        ? currentMultiValues
        : trimmed.length > 0
          ? trimmed
          : draftAnswers[question.id];
    if (
      answerValue === undefined ||
      (Array.isArray(answerValue) && answerValue.length === 0) ||
      (typeof answerValue === "string" && answerValue.trim().length === 0)
    ) {
      return;
    }
    const nextAnswers = { ...draftAnswers, [question.id]: answerValue };
    setDraftAnswers(nextAnswers);
    if (isLastQuestion) {
      void submitAnswers(nextAnswers);
    } else {
      setQuestionIndex(clampedIndex + 1);
      setCustomText("");
    }
  };

  const showCustomInput = question.options.length === 0 || question.allowCustomAnswer !== false;

  return (
    <div
      data-sidebar-live-inline-input
      className={cn(
        "border-t border-primary/25 bg-primary/8 py-1.5 pr-2.5 text-3xs",
        nested ? "pl-6" : "pl-2.5",
      )}
    >
      <div className="flex items-start gap-1.5">
        <MessageCircleQuestionIcon
          aria-hidden="true"
          className="mt-0.5 size-3 shrink-0 text-primary"
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-1.5">
            <span className="line-clamp-2 text-2xs leading-snug text-sidebar-foreground/90">
              {question.question}
            </span>
            {first.questions.length > 1 ? (
              <span className="shrink-0 font-mono text-3xs text-muted-foreground tabular-nums">
                {`${clampedIndex + 1}/${first.questions.length}`}
              </span>
            ) : null}
          </div>

          {isResumable ? (
            <div className="mt-1.5 flex flex-col gap-1.5">
              {question.options.length > 0 ? (
                <div className="flex flex-wrap gap-1">
                  {question.options.slice(0, 5).map((option) => {
                    const value = option.value ?? option.label;
                    const selected = isMulti
                      ? currentMultiValues.includes(value)
                      : draftAnswers[question.id] === value;
                    return (
                      <SharedTooltipTrigger
                        key={value}
                        render={
                          <button
                            type="button"
                            disabled={!canRespond || submitting}
                            onClick={() => handleOptionClick(value)}
                            className={cn(
                              "max-w-full cursor-pointer truncate rounded-md border px-1.5 py-0.5 text-3xs font-medium transition-colors outline-hidden ring-ring focus-visible:ring-2 focus-visible:ring-inset disabled:opacity-50",
                              selected
                                ? "border-primary/60 bg-primary/20 text-primary"
                                : "border-border/70 bg-background/60 text-foreground/90 hover:border-primary/45 hover:bg-primary/12",
                            )}
                          />
                        }
                        label={option.description || option.label}
                        side="top"
                      >
                        {option.label}
                      </SharedTooltipTrigger>
                    );
                  })}
                </div>
              ) : null}

              {isMulti && currentMultiValues.length > 0 ? (
                <button
                  type="button"
                  disabled={!canRespond || submitting}
                  onClick={handleSubmitStep}
                  className="inline-flex w-fit cursor-pointer items-center gap-1 rounded-md bg-primary px-2 py-0.5 text-3xs font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
                >
                  <SendHorizontalIcon className="size-2.5" />
                  <span>{isLastQuestion ? gt`Send answer` : gt`Next`}</span>
                </button>
              ) : null}

              {showCustomInput && question.options.length === 0 ? (
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    handleSubmitStep();
                  }}
                  className="flex items-center gap-1"
                >
                  <input
                    type="text"
                    value={customText}
                    onChange={(event) => setCustomText(event.target.value)}
                    disabled={!canRespond || submitting}
                    placeholder={gt`Type a quick reply...`}
                    className="h-6 min-w-0 flex-1 rounded-md border border-border/70 bg-background/70 px-1.5 text-2xs text-foreground placeholder:text-muted-foreground/70 outline-hidden focus-visible:border-primary/60"
                  />
                  <button
                    type="submit"
                    disabled={!canRespond || submitting || customText.trim().length === 0}
                    aria-label={gt`Send answer`}
                    className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md bg-primary text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-40"
                  >
                    <SendHorizontalIcon className="size-3" />
                  </button>
                </form>
              ) : null}
            </div>
          ) : (
            <p className="mt-1 text-3xs text-muted-foreground">{gt`Open thread to answer.`}</p>
          )}

          {error !== null ? (
            <p role="alert" className="mt-1 text-3xs text-destructive">
              {error}
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
});

const MAX_MINIMIZED_PILLS = 5;

export const SidebarLiveAgentsStrip = memo(function SidebarLiveAgentsStrip({
  threads,
  routeThreadKey,
  projectByKey,
  providerEntriesByEnvironment,
  scrollAnchorRef,
  onOpenThread,
  onAltClickThread,
}: {
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
  readonly routeThreadKey: string | null;
  readonly projectByKey: ReadonlyMap<string, EnvironmentProject>;
  readonly providerEntriesByEnvironment: ReadonlyMap<
    string,
    ReadonlyMap<string, SidebarProviderEntry>
  >;
  readonly scrollAnchorRef: RefObject<HTMLElement | null>;
  readonly onOpenThread: (threadRef: ScopedThreadRef) => void;
  readonly onAltClickThread: (threadRef: ScopedThreadRef) => void;
}) {
  const gt = useGT();
  const [autoMinimized, setAutoMinimized] = useState(false);
  const [manualOverride, setManualOverride] = useState<"expanded" | "minimized" | null>(null);
  const [collapsedParents, setCollapsedParents] = useState<ReadonlySet<string>>(() => new Set());
  const [orphansCollapsed, setOrphansCollapsed] = useState(false);

  const { snapshot: meterSnapshot } = useAgentOutputMeter();
  const { groups: splitGroups } = useSplitThreadState();
  const unreadExpiredBefore = useUnreadExpiredBefore();

  const model = buildLiveAgentsModel(threads);
  const attentionQueue = selectAttentionQueue(threads, undefined, unreadExpiredBefore);
  const hasEntries = model.groups.length > 0 || model.orphanSubagents.length > 0;
  const hasAttentionQueue = attentionQueue.length > 0;
  const isMac = typeof navigator !== "undefined" && isMacPlatform(navigator.platform);
  const attentionShortcutLabel = isMac ? "⌘⇧U" : "Ctrl+Shift+U";

  const activeSplitThreadKeys = (() => {
    if (routeThreadKey === null) return new Set<string>();
    const activeGroup = splitGroups.find(
      (group) =>
        group.threads.length >= 2 &&
        group.threads.some((member) => scopedThreadKey(member) === routeThreadKey),
    );
    if (!activeGroup) return new Set<string>();
    return new Set(activeGroup.threads.map((member) => scopedThreadKey(member)));
  })();

  const jumpToNextAttention = useEffectEvent(() => {
    const next = pickNextAttentionTarget(attentionQueue, routeThreadKey);
    if (!next) return;
    onOpenThread(scopeThreadRef(next.thread.environmentId, next.thread.id));
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- global Cmd/Ctrl+Shift+U hotkey cycling through threads waiting on approval, input, or unseen completions
  useEffect(() => {
    if (!hasAttentionQueue) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat) return;
      if (isCommandPaletteOpen() || isModelPickerOpen()) return;
      const modMatch = isMac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
      if (!modMatch || !event.shiftKey || event.altKey) return;
      if (event.key.toLowerCase() !== "u") return;
      event.preventDefault();
      event.stopPropagation();
      jumpToNextAttention();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [hasAttentionQueue, isMac]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- auto-minimizes the sticky live strip when the thread list scrolls down
  useEffect(() => {
    if (!hasEntries) return;
    const anchor = scrollAnchorRef.current;
    const viewport = anchor?.closest<HTMLElement>('[data-slot="scroll-area-viewport"]') ?? null;
    if (!viewport) return;

    const handleScroll = () => {
      setAutoMinimized((current) => {
        const next = resolveLiveStripAutoMinimized({
          currentlyMinimized: current,
          scrollTop: viewport.scrollTop,
          scrollHeight: viewport.scrollHeight,
          clientHeight: viewport.clientHeight,
        });
        if (!next && current) {
          setManualOverride(null);
        }
        return next;
      });
    };

    handleScroll();
    viewport.addEventListener("scroll", handleScroll, { passive: true });
    return () => {
      viewport.removeEventListener("scroll", handleScroll);
    };
  }, [hasEntries, scrollAnchorRef]);

  if (!hasEntries && !hasAttentionQueue) return null;

  // Compact unseen-ready jump strip when no agents are actively running.
  if (!hasEntries && hasAttentionQueue) {
    const first = attentionQueue[0]!;
    const hasOnlyUnseen = attentionQueue.every((entry) => entry.kind === "unseen");
    return (
      <div className="mt-1.5" data-sidebar-attention-strip>
        <div className="flex w-full min-w-0 items-center overflow-hidden rounded-lg border border-sidebar-border/80 bg-sidebar/65 backdrop-blur-xs">
          <button
            type="button"
            onClick={() => jumpToNextAttention()}
            className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 px-2.5 py-1.5 text-left text-2xs text-sidebar-muted-foreground transition-colors outline-hidden ring-ring hover:bg-sidebar-row-hover hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-inset"
          >
            <BellDotIcon className="size-3.5 shrink-0 text-primary" />
            <span className="min-w-0 flex-1 truncate font-medium text-sidebar-foreground">
              {attentionQueue.length === 1
                ? first.thread.title.trim() || gt`Ready thread`
                : gt`${{ count: attentionQueue.length }} threads ready for you`}
            </span>
            <span className="shrink-0 rounded-sm bg-muted/70 px-1 py-0.5 text-3xs font-medium text-muted-foreground">
              {attentionShortcutLabel}
            </span>
          </button>
          {hasOnlyUnseen ? (
            <SharedTooltipTrigger
              render={
                <button
                  type="button"
                  aria-label={gt`Mark all finished threads as read`}
                  onClick={() => markAllUnseenCompletionsRead()}
                  className="inline-flex h-full shrink-0 cursor-pointer items-center justify-center border-l border-sidebar-border/50 px-2 py-1.5 text-muted-foreground transition-colors outline-hidden ring-ring hover:bg-sidebar-row-hover hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-inset"
                />
              }
              label={gt`Mark all read`}
              side="bottom"
            >
              <CheckCheckIcon className="size-3" />
            </SharedTooltipTrigger>
          ) : null}
        </div>
      </div>
    );
  }

  const isMinimized =
    manualOverride === "minimized" ? true : manualOverride === "expanded" ? false : autoMinimized;

  const hasAttention = model.attentionCount > 0;
  const parentsWithSubagents = model.groups
    .filter((group) => group.subagents.length > 0)
    .map((group) => group.parentKey);
  const anySubagentVisible =
    parentsWithSubagents.some((key) => !collapsedParents.has(key)) ||
    (model.orphanSubagents.length > 0 && !orphansCollapsed);

  const priorityLabel = (priority: LiveAgentPriority) => {
    switch (priority) {
      case "approval":
        return gt`Approval`;
      case "input":
        return gt`Input`;
      case "working":
        return gt`Working`;
    }
  };

  const formatContextTooltip = (metrics: LiveThreadMeterMetrics | undefined): string | null => {
    const ctx = metrics?.contextWindow;
    if (!ctx) return null;
    return gt`Context ${{ used: formatCompactTokenCount(ctx.usedTokens) }} / ${{ max: formatCompactTokenCount(ctx.maxTokens) }} (${{ pct: ctx.usedPercentage }}%)`;
  };

  const toggleMinimized = () => {
    setManualOverride(isMinimized ? "expanded" : "minimized");
  };

  const toggleAllSubagents = () => {
    if (anySubagentVisible) {
      setCollapsedParents(new Set(parentsWithSubagents));
      setOrphansCollapsed(true);
    } else {
      setCollapsedParents(new Set());
      setOrphansCollapsed(false);
    }
  };

  const toggleParentSubagents = (parentKey: string) => {
    setCollapsedParents((current) => {
      const next = new Set(current);
      if (next.has(parentKey)) {
        next.delete(parentKey);
      } else {
        next.add(parentKey);
      }
      return next;
    });
  };

  const handleThreadClick = (
    ref: ScopedThreadRef,
    allowSplit: boolean,
    event: ReactMouseEvent<HTMLButtonElement>,
  ) => {
    event.stopPropagation();
    if (allowSplit && event.altKey && !event.metaKey && !event.ctrlKey && !event.shiftKey) {
      event.preventDefault();
      onAltClickThread(ref);
      return;
    }
    onOpenThread(ref);
  };

  const renderSplitIndicatorOrAction = (
    ref: ScopedThreadRef,
    threadKey: string,
    allowSplit: boolean,
  ) => {
    if (!allowSplit) return null;
    if (activeSplitThreadKeys.has(threadKey)) {
      return (
        <SharedTooltipTrigger
          render={
            <span
              role="img"
              aria-label={gt`Open in current split`}
              className="inline-flex size-4 shrink-0 items-center justify-center text-primary/80"
            />
          }
          label={gt`In current split`}
          side="top"
        >
          <Columns2Icon className="size-2.5" />
        </SharedTooltipTrigger>
      );
    }
    if (routeThreadKey === null || routeThreadKey === threadKey) return null;
    return (
      <SharedTooltipTrigger
        render={
          <button
            type="button"
            aria-label={gt`Open in split view`}
            onClick={(event) => {
              event.stopPropagation();
              onAltClickThread(ref);
            }}
            className="hidden size-4 shrink-0 cursor-pointer items-center justify-center rounded-sm text-muted-foreground transition-colors outline-hidden ring-ring hover:bg-sidebar-row-active hover:text-sidebar-foreground focus-visible:inline-flex focus-visible:ring-2 focus-visible:ring-inset group-hover/live-row:inline-flex"
          />
        }
        label={gt`Split side-by-side`}
        side="top"
      >
        <Columns2Icon className="size-2.5" />
      </SharedTooltipTrigger>
    );
  };

  const renderSubagentRow = (sub: LiveSubagentItem, nested: boolean) => {
    const ref = scopeThreadRef(sub.targetThread.environmentId, sub.targetThread.id);
    const style = priorityBadgeStyle(sub.priority);
    const isActive = sub.threadKey !== null && routeThreadKey === sub.threadKey;
    const title = sub.title || gt`Subagent`;
    const modelInfo = resolveSubagentModelInfo(sub, providerEntriesByEnvironment);
    const metrics =
      sub.threadKey !== null ? meterSnapshot.threadMetricsByKey.get(sub.threadKey) : undefined;
    const tokPerSec = metrics?.currentTokPerSec ?? 0;
    const contextNote = formatContextTooltip(metrics);
    const tooltip = [
      gt`Subagent`,
      title,
      modelInfo.label,
      tokPerSec > 0 ? gt`${{ rate: tokPerSec }} tok/s` : null,
      contextNote,
      sub.parentTitle ? gt`in ${{ parent: sub.parentTitle }}` : null,
      priorityLabel(sub.priority),
      sub.kind === "thread" ? gt`⌥-click to split` : null,
    ]
      .filter((part): part is string => part !== null)
      .join(" · ");

    return (
      <div key={sub.key} className="relative flex flex-col">
        <div
          className={cn(
            "group/live-row relative flex w-full min-w-0 items-start gap-1 pr-2 transition-colors hover:bg-sidebar-row-hover",
            isActive
              ? "bg-sidebar-row-active/60 font-medium text-sidebar-foreground"
              : "text-sidebar-muted-foreground",
          )}
        >
          <SharedTooltipTrigger
            render={
              <ThreadPrefetchButton
                type="button"
                threadRef={ref}
                data-sidebar-live-subagent={sub.kind}
                onClick={(event) => handleThreadClick(ref, sub.kind === "thread", event)}
                className={cn(
                  "flex min-w-0 flex-1 cursor-pointer items-start gap-1.5 py-1.5 text-left text-2xs outline-hidden ring-ring focus-visible:ring-2 focus-visible:ring-inset",
                  nested ? "pl-6" : "pl-2.5",
                )}
              />
            }
            label={tooltip}
            side="right"
          >
            <span
              aria-hidden="true"
              className={cn(
                "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-sm ring-1 ring-inset",
                sub.priority === "approval"
                  ? "bg-warning/16 text-warning ring-warning/30"
                  : sub.priority === "input"
                    ? "bg-primary/14 text-primary ring-primary/25"
                    : "bg-muted/65 text-muted-foreground ring-sidebar-border/60",
              )}
            >
              <BotIcon className="size-2.5" />
            </span>
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="min-w-0 truncate leading-tight">{title}</span>
              <LiveModelMeta
                info={modelInfo}
                contextWindow={metrics?.contextWindow ?? null}
                currentActivity={
                  sub.priority === "working" ? (metrics?.currentActivity ?? null) : null
                }
              />
            </span>
          </SharedTooltipTrigger>

          <span className="mt-1.5 flex shrink-0 items-center gap-1">
            {sub.threadKey !== null
              ? renderSplitIndicatorOrAction(ref, sub.threadKey, sub.kind === "thread")
              : null}
            {!nested ? (
              <span className="shrink-0 rounded-sm bg-muted/65 px-1 py-0.5 text-3xs leading-none font-medium text-muted-foreground">
                {gt`Sub`}
              </span>
            ) : null}
            <span
              className={cn(
                "inline-flex shrink-0 items-center gap-1 pr-0.5 text-3xs font-medium tabular-nums",
                style.textClass,
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  "size-1.5 rounded-full",
                  style.dotClass,
                  style.pulse && "animate-pulse",
                )}
              />
              <span>
                {sub.priority === "working" && tokPerSec > 0
                  ? gt`${{ rate: tokPerSec }}/s`
                  : priorityLabel(sub.priority)}
              </span>
            </span>
          </span>
          <ContextFillHairline contextWindow={metrics?.contextWindow ?? null} />
        </div>
        {sub.thread !== null && sub.thread.hasPendingApprovals ? (
          <InlineLiveApprovalTray threadRef={ref} nested={nested} />
        ) : null}
        {sub.thread !== null &&
        !sub.thread.hasPendingApprovals &&
        sub.thread.hasPendingUserInput ? (
          <InlineLiveUserInputTray threadRef={ref} nested={nested} />
        ) : null}
      </div>
    );
  };

  if (isMinimized) {
    const minimizedItems =
      model.groups.length > 0
        ? model.groups.map((group) => ({
            key: group.parentKey,
            thread: group.parent,
            priority: group.groupPriority,
            isSubagent: false,
            subagentCount: group.subagents.length,
          }))
        : model.orphanSubagents.map((sub) => ({
            key: sub.key,
            thread: sub.targetThread,
            priority: sub.priority,
            isSubagent: true,
            subagentCount: 0,
          }));
    const shownItems = minimizedItems.slice(0, MAX_MINIMIZED_PILLS);
    const extraCount = minimizedItems.length - shownItems.length;

    return (
      <div className="mt-1.5" data-sidebar-live-agents="minimized">
        <div
          className={cn(
            "flex items-center gap-1.5 rounded-lg border px-2 py-1 backdrop-blur-xs transition-colors",
            hasAttention
              ? "border-warning/40 bg-warning-surface/50"
              : "border-sidebar-border/80 bg-sidebar/65",
          )}
        >
          <button
            type="button"
            onClick={toggleMinimized}
            aria-expanded={false}
            aria-label={gt`Expand live agents`}
            className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-sm px-0.5 py-0.5 text-3xs font-medium text-muted-foreground transition-colors outline-hidden ring-ring hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-inset"
          >
            <span
              aria-hidden="true"
              className={cn(
                "size-1.5 rounded-full",
                hasAttention ? "bg-warning" : "animate-pulse bg-info",
              )}
            />
            <span>{gt`Live`}</span>
            <span className="rounded-sm bg-muted/70 px-1 text-3xs tabular-nums">
              {model.mainThreadCount > 0 ? model.mainThreadCount : model.subagentCount}
            </span>
          </button>

          {model.subagentCount > 0 && model.mainThreadCount > 0 ? (
            <button
              type="button"
              onClick={toggleMinimized}
              aria-label={gt`Show running subagents`}
              className={cn(
                "inline-flex shrink-0 cursor-pointer items-center gap-0.5 rounded-sm px-1 py-0.5 text-3xs font-medium tabular-nums transition-colors outline-hidden ring-ring focus-visible:ring-2 focus-visible:ring-inset",
                model.subagentAttentionCount > 0
                  ? "bg-warning/16 text-warning-foreground ring-1 ring-inset ring-warning/30"
                  : "bg-muted/65 text-muted-foreground hover:text-sidebar-foreground",
              )}
            >
              <BotIcon className="size-2.5 shrink-0" />
              <span>{model.subagentCount}</span>
            </button>
          ) : null}

          <div className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden">
            {shownItems.map((item) => {
              const ref = scopeThreadRef(item.thread.environmentId, item.thread.id);
              const project =
                projectByKey.get(`${item.thread.environmentId}:${item.thread.projectId}`) ?? null;
              const modelInfo = resolveThreadModelInfo(item.thread, providerEntriesByEnvironment);
              const metrics = meterSnapshot.threadMetricsByKey.get(item.key);
              const style = priorityBadgeStyle(item.priority);
              const isActive = routeThreadKey === item.key;
              const title = item.thread.title.trim() || gt`Thread`;
              const tooltip = [
                item.isSubagent ? gt`Subagent` : null,
                title,
                modelInfo.label,
                metrics && metrics.currentTokPerSec > 0
                  ? gt`${{ rate: metrics.currentTokPerSec }} tok/s`
                  : null,
                formatContextTooltip(metrics),
                priorityLabel(item.priority),
                gt`⌥-click to split`,
              ]
                .filter((part): part is string => part !== null)
                .join(" · ");

              return (
                <SharedTooltipTrigger
                  key={item.key}
                  render={
                    <ThreadPrefetchButton
                      type="button"
                      threadRef={ref}
                      aria-label={tooltip}
                      onClick={(event) => handleThreadClick(ref, true, event)}
                      className={cn(
                        "relative inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-sm transition-colors outline-hidden ring-ring hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset",
                        isActive && "bg-sidebar-row-active ring-1 ring-inset ring-sidebar-border",
                      )}
                    />
                  }
                  label={tooltip}
                  side="bottom"
                >
                  {item.isSubagent ? (
                    <BotIcon className="size-3 shrink-0 text-muted-foreground" />
                  ) : project ? (
                    <ProjectFavicon project={project} className="size-3.5 shrink-0" />
                  ) : (
                    <span
                      aria-hidden="true"
                      className={cn("size-2 rounded-full", style.dotClass)}
                    />
                  )}
                  <span
                    aria-hidden="true"
                    className={cn(
                      "absolute right-0 bottom-0 size-1.5 rounded-full ring-1 ring-sidebar",
                      style.dotClass,
                      style.pulse && "animate-pulse",
                    )}
                  />
                </SharedTooltipTrigger>
              );
            })}
            {extraCount > 0 ? (
              <span className="text-3xs text-muted-foreground tabular-nums">{`+${extraCount}`}</span>
            ) : null}
          </div>

          {hasAttentionQueue ? (
            <SharedTooltipTrigger
              render={
                <button
                  type="button"
                  onClick={() => jumpToNextAttention()}
                  aria-label={gt`Jump to next thread needing attention`}
                  className={cn(
                    "inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-sm px-1 py-0.5 text-3xs font-medium tabular-nums transition-colors outline-hidden ring-ring focus-visible:ring-2 focus-visible:ring-inset",
                    hasAttention
                      ? "bg-warning/16 text-warning-foreground hover:bg-warning/24"
                      : "bg-muted/70 text-sidebar-foreground hover:bg-sidebar-row-hover",
                  )}
                />
              }
              label={gt`Next needing you (${{ shortcut: attentionShortcutLabel }})`}
              side="bottom"
            >
              <BellDotIcon className="size-2.5" />
              <span>{attentionQueue.length}</span>
            </SharedTooltipTrigger>
          ) : null}

          <button
            type="button"
            onClick={toggleMinimized}
            aria-label={gt`Expand live agents`}
            className="inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-sm text-muted-foreground transition-colors outline-hidden ring-ring hover:bg-sidebar-row-hover hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-inset"
          >
            <ChevronDownIcon className="size-3" />
          </button>
        </div>
      </div>
    );
  }

  const headerPrimaryCount =
    model.mainThreadCount > 0 ? model.mainThreadCount : model.subagentCount;

  return (
    <div className="mt-1.5" data-sidebar-live-agents="expanded">
      <div
        className={cn(
          "overflow-hidden rounded-lg border backdrop-blur-xs transition-colors",
          hasAttention
            ? "border-warning/40 bg-warning-surface/50"
            : "border-sidebar-border/80 bg-sidebar/65",
        )}
      >
        <div className="flex items-center justify-between gap-1 border-b border-sidebar-border/50 px-2.5 py-1">
          <div className="flex min-w-0 items-center gap-1.5">
            <button
              type="button"
              onClick={toggleMinimized}
              aria-expanded
              aria-label={gt`Minimize live agents`}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 text-3xs font-medium text-muted-foreground transition-colors outline-hidden ring-ring hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-inset"
            >
              <span
                aria-hidden="true"
                className={cn(
                  "size-1.5 rounded-full",
                  hasAttention ? "bg-warning" : "animate-pulse bg-info",
                )}
              />
              <span>{gt`Live`}</span>
              <span className="rounded-sm bg-muted/70 px-1 text-3xs tabular-nums">
                {headerPrimaryCount}
              </span>
            </button>

            {model.subagentCount > 0 ? (
              <SharedTooltipTrigger
                render={
                  <button
                    type="button"
                    data-sidebar-live-subagents-toggle
                    onClick={toggleAllSubagents}
                    aria-expanded={anySubagentVisible}
                    aria-label={
                      anySubagentVisible ? gt`Collapse all subagents` : gt`Expand all subagents`
                    }
                    className={cn(
                      "inline-flex shrink-0 cursor-pointer items-center gap-0.5 rounded-sm px-1.5 py-0.5 text-3xs font-medium tabular-nums transition-colors outline-hidden ring-ring focus-visible:ring-2 focus-visible:ring-inset",
                      !anySubagentVisible && model.subagentAttentionCount > 0
                        ? "bg-warning/16 text-warning-foreground ring-1 ring-inset ring-warning/30 hover:bg-warning/24"
                        : "bg-muted/65 text-muted-foreground hover:bg-sidebar-row-hover hover:text-sidebar-foreground",
                    )}
                  />
                }
                label={
                  anySubagentVisible ? gt`Collapse running subagents` : gt`Expand running subagents`
                }
                side="bottom"
              >
                <BotIcon className="size-2.5 shrink-0" />
                <span>{model.subagentCount}</span>
                {anySubagentVisible ? (
                  <ChevronDownIcon className="size-2.5 shrink-0 opacity-75" />
                ) : (
                  <ChevronRightIcon className="size-2.5 shrink-0 opacity-75" />
                )}
              </SharedTooltipTrigger>
            ) : null}
          </div>

          <span className="flex shrink-0 items-center gap-1.5">
            {hasAttentionQueue ? (
              <SharedTooltipTrigger
                render={
                  <button
                    type="button"
                    data-sidebar-attention-jump
                    onClick={() => jumpToNextAttention()}
                    aria-label={gt`Jump to next thread needing you`}
                    className={cn(
                      "inline-flex cursor-pointer items-center gap-1 rounded-sm px-1.5 py-0.5 text-3xs font-medium tabular-nums transition-colors outline-hidden ring-ring focus-visible:ring-2 focus-visible:ring-inset",
                      hasAttention
                        ? "bg-warning/16 text-warning-foreground ring-1 ring-inset ring-warning/30 hover:bg-warning/24"
                        : "bg-muted/65 text-sidebar-foreground hover:bg-sidebar-row-hover",
                    )}
                  />
                }
                label={gt`Jump to next needing you (${{ shortcut: attentionShortcutLabel }})`}
                side="bottom"
              >
                <BellDotIcon className="size-2.5 shrink-0" />
                <span>{attentionQueue.length}</span>
                <span className="opacity-70">{attentionShortcutLabel}</span>
              </SharedTooltipTrigger>
            ) : (
              <span className="text-3xs text-muted-foreground/70">{gt`⌥-click to split`}</span>
            )}
            <button
              type="button"
              onClick={toggleMinimized}
              aria-label={gt`Minimize live agents`}
              className="inline-flex size-4 cursor-pointer items-center justify-center rounded-sm text-muted-foreground/70 transition-colors outline-hidden ring-ring hover:bg-sidebar-row-hover hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-inset"
            >
              <ChevronUpIcon className="size-3" />
            </button>
          </span>
        </div>

        <div className="flex max-h-68 flex-col divide-y divide-sidebar-border/40 overflow-y-auto">
          {model.groups.map((group) => {
            const ref = scopeThreadRef(group.parent.environmentId, group.parent.id);
            const project =
              projectByKey.get(`${group.parent.environmentId}:${group.parent.projectId}`) ?? null;
            const modelInfo = resolveThreadModelInfo(group.parent, providerEntriesByEnvironment);
            const metrics = meterSnapshot.threadMetricsByKey.get(group.parentKey);
            const tokPerSec = metrics?.currentTokPerSec ?? 0;
            const statusPriority = group.parentPriority ?? group.groupPriority;
            const style = priorityBadgeStyle(statusPriority);
            const isActive = routeThreadKey === group.parentKey;
            const hasSubagents = group.subagents.length > 0;
            const isSubagentsCollapsed = collapsedParents.has(group.parentKey);
            const hasSubagentAttention = group.subagents.some((sub) => sub.priority !== "working");
            const contextNote = formatContextTooltip(metrics);

            return (
              <div key={group.parentKey} className="flex flex-col">
                <div
                  className={cn(
                    "group/live-row relative flex w-full min-w-0 items-start gap-1 pr-2 transition-colors hover:bg-sidebar-row-hover",
                    isActive
                      ? "bg-sidebar-row-active/60 font-medium text-sidebar-foreground"
                      : "text-sidebar-muted-foreground",
                  )}
                >
                  <SharedTooltipTrigger
                    render={
                      <ThreadPrefetchButton
                        type="button"
                        threadRef={ref}
                        onClick={(event) => handleThreadClick(ref, true, event)}
                        className="flex min-w-0 flex-1 cursor-pointer items-start gap-2 py-1.5 pl-2.5 text-left text-xs outline-hidden ring-ring focus-visible:ring-2 focus-visible:ring-inset"
                      />
                    }
                    label={[
                      group.parent.title.trim() || gt`Thread`,
                      modelInfo.label,
                      tokPerSec > 0 ? gt`${{ rate: tokPerSec }} tok/s` : null,
                      contextNote,
                      gt`⌥-click to split`,
                    ]
                      .filter((part): part is string => part !== null)
                      .join(" · ")}
                    side="right"
                  >
                    {project ? (
                      <ProjectFavicon project={project} className="mt-0.5 size-3.5 shrink-0" />
                    ) : (
                      <span
                        aria-hidden="true"
                        className={cn("mt-1.5 size-1.5 shrink-0 rounded-full", style.dotClass)}
                      />
                    )}
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="min-w-0 truncate leading-tight">
                        {group.parent.title.trim() || gt`Thread`}
                      </span>
                      <LiveModelMeta
                        info={modelInfo}
                        contextWindow={metrics?.contextWindow ?? null}
                        currentActivity={
                          group.parentPriority === "working"
                            ? (metrics?.currentActivity ?? null)
                            : null
                        }
                      />
                    </span>
                  </SharedTooltipTrigger>

                  <span className="mt-1.5 flex shrink-0 items-center gap-1">
                    {renderSplitIndicatorOrAction(ref, group.parentKey, true)}
                    {hasSubagents ? (
                      <SharedTooltipTrigger
                        render={
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              toggleParentSubagents(group.parentKey);
                            }}
                            aria-expanded={!isSubagentsCollapsed}
                            aria-label={
                              isSubagentsCollapsed ? gt`Expand subagents` : gt`Collapse subagents`
                            }
                            className={cn(
                              "inline-flex shrink-0 cursor-pointer items-center gap-0.5 rounded-sm px-1 py-0.5 text-3xs font-medium tabular-nums transition-colors outline-hidden ring-ring focus-visible:ring-2 focus-visible:ring-inset",
                              isSubagentsCollapsed && hasSubagentAttention
                                ? "bg-warning/16 text-warning-foreground ring-1 ring-inset ring-warning/30 hover:bg-warning/24"
                                : "bg-muted/60 text-muted-foreground hover:bg-sidebar-row-active hover:text-sidebar-foreground",
                            )}
                          />
                        }
                        label={isSubagentsCollapsed ? gt`Show subagents` : gt`Hide subagents`}
                        side="top"
                      >
                        <BotIcon className="size-2.5 shrink-0" />
                        <span>{group.subagents.length}</span>
                        {isSubagentsCollapsed ? (
                          <ChevronRightIcon className="size-2.5 shrink-0 opacity-75" />
                        ) : (
                          <ChevronDownIcon className="size-2.5 shrink-0 opacity-75" />
                        )}
                      </SharedTooltipTrigger>
                    ) : null}

                    {group.parentPriority !== null ? (
                      <span
                        className={cn(
                          "inline-flex shrink-0 items-center gap-1 pr-0.5 text-3xs font-medium tabular-nums",
                          style.textClass,
                        )}
                      >
                        <span
                          aria-hidden="true"
                          className={cn(
                            "size-1.5 rounded-full",
                            style.dotClass,
                            style.pulse && "animate-pulse",
                          )}
                        />
                        <span>
                          {group.parentPriority === "working" && tokPerSec > 0
                            ? gt`${{ rate: tokPerSec }}/s`
                            : priorityLabel(group.parentPriority)}
                        </span>
                      </span>
                    ) : (
                      <span
                        aria-hidden="true"
                        className={cn(
                          "mr-0.5 size-1.5 shrink-0 rounded-full",
                          style.dotClass,
                          style.pulse && "animate-pulse",
                        )}
                      />
                    )}
                  </span>
                  <ContextFillHairline contextWindow={metrics?.contextWindow ?? null} />
                </div>

                {group.parent.hasPendingApprovals ? (
                  <InlineLiveApprovalTray threadRef={ref} />
                ) : null}
                {!group.parent.hasPendingApprovals && group.parent.hasPendingUserInput ? (
                  <InlineLiveUserInputTray threadRef={ref} />
                ) : null}

                {hasSubagents && !isSubagentsCollapsed ? (
                  <div className="relative flex flex-col divide-y divide-sidebar-border/25 border-t border-sidebar-border/30 bg-sidebar-control-surface/35">
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-y-1 left-3.5 w-px bg-sidebar-border/80"
                    />
                    {group.subagents.map((sub) => renderSubagentRow(sub, true))}
                  </div>
                ) : null}
              </div>
            );
          })}

          {model.orphanSubagents.length > 0 ? (
            <div className="flex flex-col">
              {model.groups.length > 0 ? (
                <button
                  type="button"
                  onClick={() => setOrphansCollapsed((current) => !current)}
                  aria-expanded={!orphansCollapsed}
                  className="flex w-full cursor-pointer items-center gap-1.5 bg-sidebar-control-surface/40 px-2.5 py-1 text-left text-3xs font-medium text-muted-foreground transition-colors outline-hidden ring-ring hover:bg-sidebar-row-hover hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-inset"
                >
                  <BotIcon className="size-3 shrink-0" />
                  <span className="flex-1 truncate">{gt`Subagents`}</span>
                  <span className="rounded-sm bg-muted/65 px-1 text-3xs tabular-nums">
                    {model.orphanSubagents.length}
                  </span>
                  {orphansCollapsed ? (
                    <ChevronRightIcon className="size-3 shrink-0 opacity-75" />
                  ) : (
                    <ChevronDownIcon className="size-3 shrink-0 opacity-75" />
                  )}
                </button>
              ) : null}
              {!orphansCollapsed ? (
                <div className="flex flex-col divide-y divide-sidebar-border/25 bg-sidebar-control-surface/30">
                  {model.orphanSubagents.map((sub) => renderSubagentRow(sub, false))}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
});

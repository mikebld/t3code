import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/models";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { formatModelSlugName } from "@t3tools/shared/model";
import { useGT } from "gt-react";
import { BotIcon, ChevronDownIcon, ChevronRightIcon, ChevronUpIcon } from "lucide-react";
import {
  memo,
  useEffect,
  useState,
  type MouseEvent as ReactMouseEvent,
  type RefObject,
} from "react";

import { cn } from "../../lib/utils";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { getTriggerDisplayModelName } from "../chat/providerIconUtils";
import { ProjectFavicon } from "../ProjectFavicon";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import {
  buildLiveAgentsModel,
  resolveLiveStripAutoMinimized,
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

function LiveModelMeta({ info }: { readonly info: ResolvedLiveModelInfo }) {
  if (info.providerEntry === null && info.label === null) return null;
  return (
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
    </span>
  );
}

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

  const model = buildLiveAgentsModel(threads);
  const hasEntries = model.groups.length > 0 || model.orphanSubagents.length > 0;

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

  if (!hasEntries) return null;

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

  const renderSubagentRow = (sub: LiveSubagentItem, nested: boolean) => {
    const ref = scopeThreadRef(sub.targetThread.environmentId, sub.targetThread.id);
    const style = priorityBadgeStyle(sub.priority);
    const isActive = sub.threadKey !== null && routeThreadKey === sub.threadKey;
    const title = sub.title || gt`Subagent`;
    const modelInfo = resolveSubagentModelInfo(sub, providerEntriesByEnvironment);
    const tooltip = [
      gt`Subagent`,
      title,
      modelInfo.label,
      sub.parentTitle ? gt`in ${{ parent: sub.parentTitle }}` : null,
      priorityLabel(sub.priority),
      sub.kind === "thread" ? gt`⌥-click to split` : null,
    ]
      .filter((part): part is string => part !== null)
      .join(" · ");

    return (
      <SharedTooltipTrigger
        key={sub.key}
        render={
          <button
            type="button"
            data-sidebar-live-subagent={sub.kind}
            onClick={(event) => handleThreadClick(ref, sub.kind === "thread", event)}
            className={cn(
              "relative flex w-full min-w-0 cursor-pointer items-start gap-1.5 py-1.5 pr-2.5 text-left text-2xs transition-colors outline-hidden ring-ring hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset active:bg-sidebar-row-active",
              nested ? "pl-6" : "pl-2.5",
              isActive
                ? "bg-sidebar-row-active/60 font-medium text-sidebar-foreground"
                : "text-sidebar-muted-foreground",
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
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="min-w-0 flex-1 truncate leading-tight">{title}</span>
            {!nested ? (
              <span className="shrink-0 rounded-sm bg-muted/65 px-1 py-0.5 text-3xs leading-none font-medium text-muted-foreground">
                {gt`Sub`}
              </span>
            ) : null}
            <span
              className={cn(
                "inline-flex shrink-0 items-center gap-1 text-3xs font-medium",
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
              <span>{priorityLabel(sub.priority)}</span>
            </span>
          </span>
          <LiveModelMeta info={modelInfo} />
        </span>
      </SharedTooltipTrigger>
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
              const style = priorityBadgeStyle(item.priority);
              const isActive = routeThreadKey === item.key;
              const title = item.thread.title.trim() || gt`Thread`;
              const tooltip = [
                item.isSubagent ? gt`Subagent` : null,
                title,
                modelInfo.label,
                priorityLabel(item.priority),
                gt`⌥-click to split`,
              ]
                .filter((part): part is string => part !== null)
                .join(" · ");

              return (
                <SharedTooltipTrigger
                  key={item.key}
                  render={
                    <button
                      type="button"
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

          {model.attentionCount > 0 ? (
            <span className="shrink-0 text-3xs font-medium text-warning-foreground tabular-nums">
              {model.attentionCount === 1
                ? gt`Needs you`
                : gt`${{ count: model.attentionCount }} need you`}
            </span>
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
            <span className="text-3xs text-muted-foreground/70">{gt`⌥-click to split`}</span>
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

        <div className="flex max-h-60 flex-col divide-y divide-sidebar-border/40 overflow-y-auto">
          {model.groups.map((group) => {
            const ref = scopeThreadRef(group.parent.environmentId, group.parent.id);
            const project =
              projectByKey.get(`${group.parent.environmentId}:${group.parent.projectId}`) ?? null;
            const modelInfo = resolveThreadModelInfo(group.parent, providerEntriesByEnvironment);
            const statusPriority = group.parentPriority ?? group.groupPriority;
            const style = priorityBadgeStyle(statusPriority);
            const isActive = routeThreadKey === group.parentKey;
            const hasSubagents = group.subagents.length > 0;
            const isSubagentsCollapsed = collapsedParents.has(group.parentKey);
            const hasSubagentAttention = group.subagents.some((sub) => sub.priority !== "working");

            return (
              <div key={group.parentKey} className="flex flex-col">
                <div
                  className={cn(
                    "flex w-full min-w-0 items-start gap-1.5 pr-2 transition-colors hover:bg-sidebar-row-hover",
                    isActive
                      ? "bg-sidebar-row-active/60 font-medium text-sidebar-foreground"
                      : "text-sidebar-muted-foreground",
                  )}
                >
                  <button
                    type="button"
                    onClick={(event) => handleThreadClick(ref, true, event)}
                    className="flex min-w-0 flex-1 cursor-pointer items-start gap-2 py-1.5 pl-2.5 text-left text-xs outline-hidden ring-ring focus-visible:ring-2 focus-visible:ring-inset"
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
                      <LiveModelMeta info={modelInfo} />
                    </span>
                  </button>

                  <span className="mt-1.5 flex shrink-0 items-center gap-1.5">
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
                          "inline-flex shrink-0 items-center gap-1 pr-0.5 text-3xs font-medium",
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
                        <span>{priorityLabel(group.parentPriority)}</span>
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
                </div>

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

import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { EnvironmentThreadState } from "@t3tools/client-runtime/state/threads";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { ProviderDriverKind, type ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useSyncExternalStore } from "react";

import { appAtomRegistry } from "../../rpc/atomRegistry";
import { primaryServerProvidersAtom, serverEnvironment } from "../../state/server";
import { environmentThreadShells, environmentThreadStateAtom } from "../../state/threads";
import {
  buildOutputMeterSnapshot,
  createOutputMeterState,
  createThreadOutputAccumulator,
  extractProjectionContextWindow,
  extractProjectionCurrentActivity,
  extractProjectionOutputTotals,
  OUTPUT_METER_BUCKET_MS,
  OUTPUT_METER_WINDOW_MS,
  reconcileThreadOutputSample,
  recordThreadTokens,
  upsertThreadMeterMeta,
  type OutputMeterSnapshot,
  type ThreadOutputAccumulator,
} from "./agentOutputMeter.logic";

const OPEN_STORAGE_KEY = "t3code:sidebar-agent-output-meter-open";
const MAX_WATCHED_THREADS = 12;
const FINAL_FLUSH_GRACE_MS = 4_000;

interface WatchedThreadEntry {
  readonly key: string;
  readonly environmentId: EnvironmentId;
  readonly threadId: EnvironmentThreadShell["id"];
  title: string;
  instanceId: ProviderInstanceId;
  readonly accumulator: ThreadOutputAccumulator;
  stoppedAt: number | null;
  unsubscribe: () => void;
}

export interface AgentOutputMeterViewState {
  readonly isOpen: boolean;
  readonly hasLiveOutput: boolean;
  readonly snapshot: OutputMeterSnapshot;
}

const sampleState = createOutputMeterState();
const watchedThreads = new Map<string, WatchedThreadEntry>();
const listeners = new Set<() => void>();

let isOpen = readInitialOpen();
let lastTokenAtMs = 0;
let shellsUnsubscribe: (() => void) | null = null;
let providersUnsubscribe: (() => void) | null = null;
let tickIntervalId: number | null = null;
let cachedView: AgentOutputMeterViewState | null = null;

function readInitialOpen(): boolean {
  try {
    const raw = window.localStorage.getItem(OPEN_STORAGE_KEY);
    if (raw === "false") return false;
    if (raw === "true") return true;
  } catch {
    // Ignore storage access errors.
  }
  return true;
}

function writeOpen(next: boolean): void {
  try {
    window.localStorage.setItem(OPEN_STORAGE_KEY, next ? "true" : "false");
  } catch {
    // Ignore storage access errors.
  }
}

function inferDriverKind(
  environmentId: EnvironmentId,
  instanceId: ProviderInstanceId,
): ProviderDriverKind {
  const providers = appAtomRegistry.get(serverEnvironment.providersValueAtom(environmentId));
  const match = providers?.find((provider) => provider.instanceId === instanceId);
  if (match) return match.driver;

  const lower = String(instanceId).toLowerCase();
  if (lower.includes("claude")) return ProviderDriverKind.make("claudeAgent");
  if (lower.includes("codex") || lower.includes("openai")) return ProviderDriverKind.make("codex");
  if (lower.includes("antigravity") || lower.includes("gemini")) {
    return ProviderDriverKind.make("antigravity");
  }
  return ProviderDriverKind.make(String(instanceId));
}

function isThreadStreamingCandidate(thread: EnvironmentThreadShell): boolean {
  if (thread.archivedAt != null || thread.deletedAt != null) return false;
  if (thread.remoteWorking) return true;
  if (thread.hasPendingApprovals || thread.hasPendingUserInput) return true;
  const status = thread.runtime?.status;
  return (
    status === "running" ||
    status === "starting" ||
    status === "preparing" ||
    status === "queued" ||
    status === "waiting"
  );
}

function collectPinnedDrivers(): ProviderDriverKind[] {
  const pinned: ProviderDriverKind[] = [];
  const seen = new Set<string>();

  for (const entry of watchedThreads.values()) {
    if (entry.stoppedAt !== null) continue;
    const driver = inferDriverKind(entry.environmentId, entry.instanceId);
    if (!seen.has(driver)) {
      seen.add(driver);
      pinned.push(driver);
    }
  }

  if (pinned.length === 0 && sampleState.bucketsByDriver.size === 0) {
    const primaryProviders = appAtomRegistry.get(primaryServerProvidersAtom);
    for (const provider of primaryProviders) {
      if (!provider.enabled || !provider.installed) continue;
      if (!seen.has(provider.driver)) {
        seen.add(provider.driver);
        pinned.push(provider.driver);
        if (pinned.length >= 3) break;
      }
    }
  }

  return pinned;
}

function activeWatchedThreadKeys(): Set<string> {
  const keys = new Set<string>();
  for (const [key, entry] of watchedThreads) {
    if (entry.stoppedAt === null) {
      keys.add(key);
    }
  }
  return keys;
}

function rebuildView(nowMs = Date.now()): AgentOutputMeterViewState {
  const snapshot = buildOutputMeterSnapshot(
    sampleState,
    nowMs,
    collectPinnedDrivers(),
    activeWatchedThreadKeys(),
  );
  const hasLiveOutput = snapshot.series.some((entry) => entry.currentTokPerSec > 0);
  cachedView = {
    isOpen,
    hasLiveOutput,
    snapshot,
  };
  return cachedView;
}

function emit(): void {
  rebuildView();
  for (const listener of listeners) {
    listener();
  }
}

function shouldTick(nowMs: number): boolean {
  if (listeners.size === 0) return false;
  if (watchedThreads.size > 0) return true;
  return lastTokenAtMs > 0 && nowMs - lastTokenAtMs <= OUTPUT_METER_WINDOW_MS + 2_000;
}

function syncTicker(): void {
  const nowMs = Date.now();
  if (shouldTick(nowMs)) {
    if (tickIntervalId === null) {
      tickIntervalId = window.setInterval(() => {
        const tickNow = Date.now();
        pruneStoppedWatches(tickNow);
        emit();
        if (!shouldTick(tickNow)) {
          stopTicker();
        }
      }, OUTPUT_METER_BUCKET_MS);
    }
  } else {
    stopTicker();
  }
}

function stopTicker(): void {
  if (tickIntervalId !== null) {
    window.clearInterval(tickIntervalId);
    tickIntervalId = null;
  }
}

function pruneStoppedWatches(nowMs: number): void {
  for (const [key, entry] of watchedThreads) {
    if (entry.stoppedAt !== null && nowMs - entry.stoppedAt >= FINAL_FLUSH_GRACE_MS) {
      entry.unsubscribe();
      watchedThreads.delete(key);
    }
  }
}

function watchThread(thread: EnvironmentThreadShell): void {
  const key = scopedThreadKey({ environmentId: thread.environmentId, threadId: thread.id });
  const instanceId = thread.runtime?.providerInstanceId ?? thread.modelSelection.instanceId;
  const title = thread.title.trim() || "Thread";
  const existing = watchedThreads.get(key);
  if (existing) {
    existing.instanceId = instanceId;
    existing.title = title;
    existing.stoppedAt = null;
    return;
  }

  const stateAtom = environmentThreadStateAtom(thread.environmentId, thread.id);
  const threadRef = scopeThreadRef(thread.environmentId, thread.id);
  const entry: WatchedThreadEntry = {
    key,
    environmentId: thread.environmentId,
    threadId: thread.id,
    title,
    instanceId,
    accumulator: createThreadOutputAccumulator(),
    stoppedAt: null,
    unsubscribe: () => {},
  };

  const handleState = (result: AsyncResult.AsyncResult<EnvironmentThreadState, unknown>) => {
    if (!AsyncResult.isSuccess(result) || Option.isNone(result.value.data)) return;
    const projection = result.value.data.value;
    const sample = extractProjectionOutputTotals(projection);
    const contextWindow = extractProjectionContextWindow(projection);
    const currentActivity = extractProjectionCurrentActivity(projection);
    const activeInstanceId = projection.thread.modelSelection.instanceId ?? entry.instanceId;
    const driverKind = inferDriverKind(entry.environmentId, activeInstanceId);
    const meta = {
      threadKey: entry.key,
      threadRef,
      title: projection.thread.title.trim() || entry.title,
      driverKind,
      contextWindow,
      currentActivity,
    };

    const delta = reconcileThreadOutputSample(entry.accumulator, sample);
    if (delta.total <= 0) {
      const prevMeta = sampleState.metaByThread.get(entry.key);
      const contextChanged =
        prevMeta?.contextWindow?.usedPercentage !== contextWindow?.usedPercentage ||
        prevMeta?.contextWindow?.usedTokens !== contextWindow?.usedTokens ||
        prevMeta?.currentActivity !== currentActivity ||
        prevMeta?.title !== meta.title ||
        prevMeta?.driverKind !== meta.driverKind;
      upsertThreadMeterMeta(sampleState, meta);
      if (contextChanged) {
        emit();
      }
      return;
    }

    const nowMs = Date.now();
    const activityKind =
      delta.reasoning > 0 && delta.reasoning >= delta.total / 2 ? "thinking" : "output";
    recordThreadTokens(sampleState, meta, delta.total, nowMs, activityKind);
    lastTokenAtMs = nowMs;
    syncTicker();
    emit();
  };

  entry.unsubscribe = appAtomRegistry.subscribe(stateAtom, handleState, { immediate: true });
  watchedThreads.set(key, entry);
}

function syncRunningThreads(shells: ReadonlyArray<EnvironmentThreadShell>): void {
  const nowMs = Date.now();
  const candidates = shells
    .filter(isThreadStreamingCandidate)
    .toSorted((left, right) => (right.updatedAt ?? "").localeCompare(left.updatedAt ?? ""))
    .slice(0, MAX_WATCHED_THREADS);

  const activeKeys = new Set<string>();
  for (const thread of candidates) {
    const key = scopedThreadKey({ environmentId: thread.environmentId, threadId: thread.id });
    activeKeys.add(key);
    watchThread(thread);
  }

  for (const [key, entry] of watchedThreads) {
    if (!activeKeys.has(key) && entry.stoppedAt === null) {
      entry.stoppedAt = nowMs;
    }
  }
  pruneStoppedWatches(nowMs);
  syncTicker();
  emit();
}

function ensureStarted(): void {
  if (shellsUnsubscribe !== null) return;
  shellsUnsubscribe = appAtomRegistry.subscribe(
    environmentThreadShells.quietThreadShellsAtom,
    syncRunningThreads,
    { immediate: true },
  );
  providersUnsubscribe = appAtomRegistry.subscribe(primaryServerProvidersAtom, () => {
    emit();
  });
  syncTicker();
}

function maybeStop(): void {
  if (listeners.size > 0) return;
  stopTicker();
  shellsUnsubscribe?.();
  shellsUnsubscribe = null;
  providersUnsubscribe?.();
  providersUnsubscribe = null;
  for (const entry of watchedThreads.values()) {
    entry.unsubscribe();
  }
  watchedThreads.clear();
}

export function setAgentOutputMeterOpen(next: boolean): void {
  if (isOpen === next) return;
  isOpen = next;
  writeOpen(next);
  syncTicker();
  emit();
}

export function toggleAgentOutputMeterOpen(): void {
  setAgentOutputMeterOpen(!isOpen);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  ensureStarted();
  return () => {
    listeners.delete(listener);
    maybeStop();
  };
}

function getSnapshot(): AgentOutputMeterViewState {
  if (cachedView === null) {
    return rebuildView();
  }
  return cachedView;
}

export function useAgentOutputMeter(): AgentOutputMeterViewState {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

import type { OrchestrationV2ThreadProjection, ProviderDriverKind } from "@t3tools/contracts";

export const OUTPUT_METER_WINDOW_MS = 60_000;
export const OUTPUT_METER_BUCKET_MS = 500;
export const OUTPUT_METER_BUCKET_COUNT = OUTPUT_METER_WINDOW_MS / OUTPUT_METER_BUCKET_MS;

const CHARS_PER_TOKEN = 4;

/** Causal 1.5s smoothing kernel over 500ms buckets so bursts peak cleanly and decay smoothly. */
const SMOOTHING_WEIGHTS = [0.55, 0.3, 0.15] as const;

export interface OutputMeterSampleState {
  /** Map from driverKey -> (bucketIndex -> tokens). */
  readonly bucketsByDriver: Map<string, Map<number, number>>;
  /** Most recent timestamp each driver produced output (for ordering & retention). */
  readonly lastActiveAtByDriver: Map<string, number>;
}

export interface OutputMeterSeriesSnapshot {
  readonly driverKind: ProviderDriverKind;
  readonly currentTokPerSec: number;
  readonly totalTokensInWindow: number;
  /** Ordered oldest -> newest (`OUTPUT_METER_BUCKET_COUNT` points) in tok/s. */
  readonly points: readonly number[];
}

export interface OutputMeterSnapshot {
  readonly nowMs: number;
  readonly totalTokensInWindow: number;
  readonly scaleMax: number;
  readonly series: readonly OutputMeterSeriesSnapshot[];
}

export interface ProjectionOutputTotals {
  /** Live token estimate from streamed text (assistant messages, reasoning, plans, tool inputs/edits). */
  readonly estimatedTokens: number;
  /** Exact cumulative output + reasoning tokens reported by provider turns. */
  readonly reportedTokens: number;
}

export interface ThreadOutputAccumulator {
  lastEstimated: number | null;
  lastReported: number | null;
  /** Live estimated tokens emitted since the last provider usage report, so exact usage reconciles without double-counting. */
  unreconciledEstimated: number;
}

export function createThreadOutputAccumulator(): ThreadOutputAccumulator {
  return {
    lastEstimated: null,
    lastReported: null,
    unreconciledEstimated: 0,
  };
}

/**
 * Reconciles a new projection sample against a thread's running accumulator.
 * On the first sample for a thread, establishes baselines without counting history as a spike.
 * On subsequent samples, credits live text/thinking deltas immediately and tops up any extra
 * hidden/encrypted tokens when exact provider turn usage lands (without double-counting).
 */
export function reconcileThreadOutputSample(
  accumulator: ThreadOutputAccumulator,
  sample: ProjectionOutputTotals,
): number {
  if (accumulator.lastEstimated === null || accumulator.lastReported === null) {
    accumulator.lastEstimated = sample.estimatedTokens;
    accumulator.lastReported = sample.reportedTokens;
    accumulator.unreconciledEstimated = 0;
    return 0;
  }

  let delta = 0;

  if (sample.estimatedTokens > accumulator.lastEstimated) {
    const estDelta = sample.estimatedTokens - accumulator.lastEstimated;
    delta += estDelta;
    accumulator.unreconciledEstimated += estDelta;
  }
  accumulator.lastEstimated = sample.estimatedTokens;

  if (sample.reportedTokens > accumulator.lastReported) {
    const repDelta = sample.reportedTokens - accumulator.lastReported;
    const netAdditional = Math.max(0, repDelta - accumulator.unreconciledEstimated);
    accumulator.unreconciledEstimated = Math.max(0, accumulator.unreconciledEstimated - repDelta);
    delta += netAdditional;
  }
  accumulator.lastReported = sample.reportedTokens;

  return delta;
}

export function createOutputMeterState(): OutputMeterSampleState {
  return {
    bucketsByDriver: new Map(),
    lastActiveAtByDriver: new Map(),
  };
}

export function recordDriverTokens(
  state: OutputMeterSampleState,
  driverKind: ProviderDriverKind,
  tokens: number,
  nowMs: number,
): void {
  if (!Number.isFinite(tokens) || tokens <= 0) return;
  const bucketIndex = Math.floor(nowMs / OUTPUT_METER_BUCKET_MS);
  let driverBuckets = state.bucketsByDriver.get(driverKind);
  if (!driverBuckets) {
    driverBuckets = new Map();
    state.bucketsByDriver.set(driverKind, driverBuckets);
  }
  driverBuckets.set(bucketIndex, (driverBuckets.get(bucketIndex) ?? 0) + tokens);
  state.lastActiveAtByDriver.set(driverKind, nowMs);
  pruneOldBuckets(state, bucketIndex);
}

export function pruneOldBuckets(state: OutputMeterSampleState, currentBucketIndex: number): void {
  const minKeepBucket = currentBucketIndex - OUTPUT_METER_BUCKET_COUNT - SMOOTHING_WEIGHTS.length;
  for (const [driver, buckets] of state.bucketsByDriver) {
    for (const bucketIndex of buckets.keys()) {
      if (bucketIndex < minKeepBucket) {
        buckets.delete(bucketIndex);
      }
    }
    if (buckets.size === 0) {
      state.bucketsByDriver.delete(driver);
    }
  }
}

const NICE_SCALE_STEPS = [
  100, 200, 300, 400, 500, 800, 1000, 1500, 2000, 3000, 5000, 10000,
] as const;

export function computeNiceScaleMax(peakTokPerSec: number): number {
  const target = Math.max(100, peakTokPerSec * 1.15);
  for (const step of NICE_SCALE_STEPS) {
    if (target <= step) return step;
  }
  return Math.ceil(target / 1000) * 1000;
}

export function formatCompactTokenCount(tokens: number): string {
  const rounded = Math.max(0, Math.round(tokens));
  if (rounded < 1_000) return `${rounded}`;
  if (rounded < 10_000) return `${(rounded / 1_000).toFixed(1)}K`;
  if (rounded < 1_000_000) return `${Math.round(rounded / 1_000)}K`;
  return `${(rounded / 1_000_000).toFixed(1)}M`;
}

export function buildOutputMeterSnapshot(
  state: OutputMeterSampleState,
  nowMs: number,
  pinnedDrivers: ReadonlyArray<ProviderDriverKind> = [],
): OutputMeterSnapshot {
  const currentBucket = Math.floor(nowMs / OUTPUT_METER_BUCKET_MS);
  pruneOldBuckets(state, currentBucket);
  const startBucket = currentBucket - OUTPUT_METER_BUCKET_COUNT + 1;

  const driverSet = new Set<ProviderDriverKind>(pinnedDrivers);
  for (const driver of state.bucketsByDriver.keys()) {
    driverSet.add(driver as ProviderDriverKind);
  }

  let totalTokensInWindow = 0;
  let peakRate = 0;
  const series: OutputMeterSeriesSnapshot[] = [];

  for (const driverKind of driverSet) {
    const buckets = state.bucketsByDriver.get(driverKind);
    let driverTotal = 0;
    const points: number[] = [];

    for (let index = startBucket; index <= currentBucket; index += 1) {
      const raw = buckets?.get(index) ?? 0;
      driverTotal += raw;

      let smoothedBucketTokens = 0;
      for (let offset = 0; offset < SMOOTHING_WEIGHTS.length; offset += 1) {
        smoothedBucketTokens += (buckets?.get(index - offset) ?? 0) * SMOOTHING_WEIGHTS[offset]!;
      }
      const tokPerSec = smoothedBucketTokens / (OUTPUT_METER_BUCKET_MS / 1_000);
      if (tokPerSec > peakRate) {
        peakRate = tokPerSec;
      }
      points.push(tokPerSec);
    }

    totalTokensInWindow += driverTotal;
    const currentTokPerSec = Math.round(points[points.length - 1] ?? 0);
    series.push({
      driverKind,
      currentTokPerSec,
      totalTokensInWindow: Math.round(driverTotal),
      points,
    });
  }

  series.sort((left, right) => {
    if (right.currentTokPerSec !== left.currentTokPerSec) {
      return right.currentTokPerSec - left.currentTokPerSec;
    }
    if (right.totalTokensInWindow !== left.totalTokensInWindow) {
      return right.totalTokensInWindow - left.totalTokensInWindow;
    }
    return left.driverKind.localeCompare(right.driverKind);
  });

  return {
    nowMs,
    totalTokensInWindow: Math.round(totalTokensInWindow),
    scaleMax: computeNiceScaleMax(peakRate),
    series,
  };
}

function estimateUnknownInputChars(value: unknown): number {
  if (typeof value === "string") return value.length;
  if (value === null || value === undefined) return 0;
  try {
    return JSON.stringify(value).length;
  } catch {
    return 0;
  }
}

/**
 * Extracts both live character-estimated tokens (assistant replies, thinking/reasoning, plans,
 * commands, file edits, tool inputs, and inline native subagent progress) and exact reported
 * provider turn output + reasoning tokens.
 */
export function extractProjectionOutputTotals(
  projection: Pick<OrchestrationV2ThreadProjection, "messages" | "turnItems" | "providerTurns">,
): ProjectionOutputTotals {
  let charCount = 0;

  for (const message of projection.messages) {
    if (message.role === "assistant") {
      charCount += message.text.length;
    }
  }

  for (const item of projection.turnItems) {
    switch (item.type) {
      case "reasoning":
        charCount += item.text.length;
        break;
      case "proposed_plan":
        charCount += item.markdown.length;
        break;
      case "command_execution":
        charCount += item.input.length;
        break;
      case "file_change":
        if (item.newStr !== undefined) {
          charCount += item.newStr.length;
        } else if (item.diffStr !== undefined) {
          charCount += item.diffStr.length;
        }
        break;
      case "dynamic_tool":
        charCount += estimateUnknownInputChars(item.input);
        break;
      case "subagent":
        // Count the parent's prompt to a subagent; for inline native subagents without a child
        // thread stream, also count streamed progress and result text.
        charCount += item.prompt.length;
        if (item.childThreadId === null) {
          if (item.progress !== undefined) charCount += item.progress.length;
          if (item.result !== null) charCount += item.result.length;
        }
        break;
      default:
        break;
    }
  }

  let reportedTokens = 0;
  for (const turn of projection.providerTurns) {
    const turnOutput = turn.turnTokenUsage?.outputTokens ?? 0;
    const liveOutput =
      (turn.tokenUsage?.outputTokens ?? 0) + (turn.tokenUsage?.reasoningOutputTokens ?? 0);
    reportedTokens += Math.max(turnOutput, liveOutput);
  }

  return {
    estimatedTokens: Math.round(charCount / CHARS_PER_TOKEN),
    reportedTokens,
  };
}

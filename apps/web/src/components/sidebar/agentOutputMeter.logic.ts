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

/**
 * Estimates cumulative output tokens emitted by a thread projection.
 * Combines live character counts (assistant messages, reasoning, plans, tool inputs/edits)
 * with exact reported provider turn output tokens via a monotone max so streaming chunks
 * register smoothly without double-counting when final turn usage lands.
 */
export function extractProjectionOutputTokens(
  projection: Pick<OrchestrationV2ThreadProjection, "messages" | "turnItems" | "providerTurns">,
): number {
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
      default:
        break;
    }
  }

  const estimatedFromText = Math.round(charCount / CHARS_PER_TOKEN);

  let reportedTokens = 0;
  for (const turn of projection.providerTurns) {
    const turnOutput = turn.turnTokenUsage?.outputTokens ?? 0;
    const liveOutput =
      (turn.tokenUsage?.outputTokens ?? 0) + (turn.tokenUsage?.reasoningOutputTokens ?? 0);
    reportedTokens += Math.max(turnOutput, liveOutput);
  }

  return Math.max(estimatedFromText, reportedTokens);
}

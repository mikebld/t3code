import type { OrchestrationV2ThreadProjection, ProviderDriverKind } from "@t3tools/contracts";

export const OUTPUT_METER_WINDOW_MS = 60_000;
export const OUTPUT_METER_BUCKET_MS = 500;
export const OUTPUT_METER_BUCKET_COUNT = OUTPUT_METER_WINDOW_MS / OUTPUT_METER_BUCKET_MS;

const CHARS_PER_TOKEN = 4;
const THINKING_FRESHNESS_MS = 2_500;

/** Causal 1.5s smoothing kernel over 500ms buckets so bursts peak cleanly and decay smoothly. */
const SMOOTHING_WEIGHTS = [0.55, 0.3, 0.15] as const;

export type OutputMeterActivity = "idle" | "thinking" | "output";

export interface OutputMeterSampleState {
  /** Map from driverKey -> (bucketIndex -> tokens). */
  readonly bucketsByDriver: Map<string, Map<number, number>>;
  /** Most recent timestamp each driver produced output (for ordering & retention). */
  readonly lastActiveAtByDriver: Map<string, number>;
  /** Most recent activity classification per driver. */
  readonly lastActivityByDriver: Map<
    string,
    { readonly kind: "thinking" | "output"; readonly atMs: number }
  >;
}

export interface OutputMeterSeriesSnapshot {
  readonly driverKind: ProviderDriverKind;
  readonly currentTokPerSec: number;
  readonly totalTokensInWindow: number;
  readonly activity: OutputMeterActivity;
  /** Ordered oldest -> newest (`OUTPUT_METER_BUCKET_COUNT + 1` points for seamless glide) in tok/s. */
  readonly points: readonly number[];
}

export interface OutputMeterSnapshot {
  readonly nowMs: number;
  /** Epoch ms aligned to the latest 500ms bucket boundary (for sub-bucket 60fps interpolation). */
  readonly bucketOriginMs: number;
  readonly totalTokensInWindow: number;
  readonly peakTokPerSec: number;
  readonly scaleMax: number;
  readonly series: readonly OutputMeterSeriesSnapshot[];
}

export interface ProjectionOutputTotals {
  /** Live token estimate from streamed thinking/reasoning text. */
  readonly reasoningTokens: number;
  /** Live token estimate from streamed reply, plan, command, file edit, and tool inputs. */
  readonly outputTokens: number;
  /** Exact cumulative output + reasoning tokens reported by provider turns. */
  readonly reportedTokens: number;
  /** Exact cumulative reasoning tokens reported by provider turns. */
  readonly reportedReasoningTokens: number;
}

export interface ReconciledOutputDelta {
  readonly total: number;
  readonly reasoning: number;
}

export interface ThreadOutputAccumulator {
  lastReasoning: number | null;
  lastOutput: number | null;
  lastReported: number | null;
  lastReportedReasoning: number | null;
  /** Live estimated tokens emitted since the last provider usage report, so exact usage reconciles without double-counting. */
  unreconciledEstimated: number;
}

export function createThreadOutputAccumulator(): ThreadOutputAccumulator {
  return {
    lastReasoning: null,
    lastOutput: null,
    lastReported: null,
    lastReportedReasoning: null,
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
): ReconciledOutputDelta {
  if (
    accumulator.lastReasoning === null ||
    accumulator.lastOutput === null ||
    accumulator.lastReported === null ||
    accumulator.lastReportedReasoning === null
  ) {
    accumulator.lastReasoning = sample.reasoningTokens;
    accumulator.lastOutput = sample.outputTokens;
    accumulator.lastReported = sample.reportedTokens;
    accumulator.lastReportedReasoning = sample.reportedReasoningTokens;
    accumulator.unreconciledEstimated = 0;
    return { total: 0, reasoning: 0 };
  }

  let total = 0;
  let reasoning = 0;

  if (sample.reasoningTokens > accumulator.lastReasoning) {
    const rDelta = sample.reasoningTokens - accumulator.lastReasoning;
    total += rDelta;
    reasoning += rDelta;
    accumulator.unreconciledEstimated += rDelta;
  }
  accumulator.lastReasoning = sample.reasoningTokens;

  if (sample.outputTokens > accumulator.lastOutput) {
    const oDelta = sample.outputTokens - accumulator.lastOutput;
    total += oDelta;
    accumulator.unreconciledEstimated += oDelta;
  }
  accumulator.lastOutput = sample.outputTokens;

  const repReasoningDelta = Math.max(
    0,
    sample.reportedReasoningTokens - accumulator.lastReportedReasoning,
  );
  accumulator.lastReportedReasoning = sample.reportedReasoningTokens;

  if (sample.reportedTokens > accumulator.lastReported) {
    const repDelta = sample.reportedTokens - accumulator.lastReported;
    const netAdditional = Math.max(0, repDelta - accumulator.unreconciledEstimated);
    accumulator.unreconciledEstimated = Math.max(0, accumulator.unreconciledEstimated - repDelta);
    total += netAdditional;
    if (netAdditional > 0 && repReasoningDelta > 0) {
      reasoning += Math.min(netAdditional, repReasoningDelta);
    }
  }
  accumulator.lastReported = sample.reportedTokens;

  return { total, reasoning };
}

export function createOutputMeterState(): OutputMeterSampleState {
  return {
    bucketsByDriver: new Map(),
    lastActiveAtByDriver: new Map(),
    lastActivityByDriver: new Map(),
  };
}

export function recordDriverTokens(
  state: OutputMeterSampleState,
  driverKind: ProviderDriverKind,
  tokens: number,
  nowMs: number,
  activityKind: "thinking" | "output" = "output",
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
  state.lastActivityByDriver.set(driverKind, { kind: activityKind, atMs: nowMs });
  pruneOldBuckets(state, bucketIndex);
}

export function pruneOldBuckets(state: OutputMeterSampleState, currentBucketIndex: number): void {
  const minKeepBucket =
    currentBucketIndex - OUTPUT_METER_BUCKET_COUNT - SMOOTHING_WEIGHTS.length - 1;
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
  const bucketOriginMs = currentBucket * OUTPUT_METER_BUCKET_MS;
  pruneOldBuckets(state, currentBucket);
  // Include 1 extra leading bucket on the left so sub-bucket horizontal glide never reveals a gap.
  const windowStartBucket = currentBucket - OUTPUT_METER_BUCKET_COUNT + 1;
  const plotStartBucket = windowStartBucket - 1;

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

    for (let index = plotStartBucket; index <= currentBucket; index += 1) {
      const raw = buckets?.get(index) ?? 0;
      if (index >= windowStartBucket) {
        driverTotal += raw;
      }

      let smoothedBucketTokens = 0;
      for (let offset = 0; offset < SMOOTHING_WEIGHTS.length; offset += 1) {
        smoothedBucketTokens += (buckets?.get(index - offset) ?? 0) * SMOOTHING_WEIGHTS[offset]!;
      }
      const tokPerSec = smoothedBucketTokens / (OUTPUT_METER_BUCKET_MS / 1_000);
      if (index >= windowStartBucket && tokPerSec > peakRate) {
        peakRate = tokPerSec;
      }
      points.push(tokPerSec);
    }

    totalTokensInWindow += driverTotal;
    const currentTokPerSec = Math.round(points[points.length - 1] ?? 0);
    const lastActivity = state.lastActivityByDriver.get(driverKind);
    const activity: OutputMeterActivity =
      currentTokPerSec <= 0
        ? "idle"
        : lastActivity &&
            lastActivity.kind === "thinking" &&
            nowMs - lastActivity.atMs <= THINKING_FRESHNESS_MS
          ? "thinking"
          : "output";

    series.push({
      driverKind,
      currentTokPerSec,
      totalTokensInWindow: Math.round(driverTotal),
      activity,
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
    bucketOriginMs,
    totalTokensInWindow: Math.round(totalTokensInWindow),
    peakTokPerSec: Math.round(peakRate),
    scaleMax: computeNiceScaleMax(peakRate),
    series,
  };
}

/**
 * Builds monotone cubic Hermite spline SVG paths (`linePath` and closed `areaPath`)
 * using Fritsch-Carlson tangents so curves stay silky smooth without overshooting below 0.
 * When `points` has `OUTPUT_METER_BUCKET_COUNT + 1` points, index 0 sits at `-stepX` and
 * the final point sits at `width` so translating left by `0..stepX` glides seamlessly.
 */
export function buildSmoothMeterPaths(input: {
  readonly points: readonly number[];
  readonly scaleMax: number;
  readonly width: number;
  readonly plotTop: number;
  readonly plotBottom: number;
}): { readonly linePath: string; readonly areaPath: string; readonly stepX: number } {
  const { points, scaleMax, width, plotTop, plotBottom } = input;
  const count = points.length;
  if (count === 0) {
    return { linePath: "", areaPath: "", stepX: 0 };
  }
  const plotHeight = plotBottom - plotTop;
  const yOf = (rate: number) =>
    plotBottom - (Math.max(0, Math.min(rate, scaleMax)) / scaleMax) * plotHeight;

  if (count === 1) {
    const y = yOf(points[0]!).toFixed(2);
    const linePath = `M 0 ${y} L ${width} ${y}`;
    return {
      linePath,
      areaPath: `${linePath} L ${width} ${plotBottom} L 0 ${plotBottom} Z`,
      stepX: 0,
    };
  }

  // Span the trailing `OUTPUT_METER_BUCKET_COUNT - 1` intervals across `0..width`.
  const visibleIntervals = Math.max(1, count - 2);
  const stepX = width / visibleIntervals;
  const xs: number[] = new Array(count);
  const ys: number[] = new Array(count);
  for (let i = 0; i < count; i += 1) {
    xs[i] = (i - 1) * stepX;
    ys[i] = yOf(points[i]!);
  }

  const slopes: number[] = new Array(count - 1);
  for (let i = 0; i < count - 1; i += 1) {
    slopes[i] = (ys[i + 1]! - ys[i]!) / stepX;
  }

  const tangents: number[] = new Array(count);
  tangents[0] = slopes[0]!;
  tangents[count - 1] = slopes[count - 2]!;
  for (let i = 1; i < count - 1; i += 1) {
    const prev = slopes[i - 1]!;
    const next = slopes[i]!;
    if (prev * next <= 0) {
      tangents[i] = 0;
    } else {
      tangents[i] = (prev + next) / 2;
    }
  }

  // Clamp tangents to preserve monotonicity (Fritsch-Carlson).
  for (let i = 0; i < count - 1; i += 1) {
    const slope = slopes[i]!;
    if (slope === 0) {
      tangents[i] = 0;
      tangents[i + 1] = 0;
      continue;
    }
    const alpha = tangents[i]! / slope;
    const beta = tangents[i + 1]! / slope;
    const sumSq = alpha * alpha + beta * beta;
    if (sumSq > 9) {
      const scale = 3 / Math.sqrt(sumSq);
      tangents[i] = scale * alpha * slope;
      tangents[i + 1] = scale * beta * slope;
    }
  }

  const thirdStep = stepX / 3;
  let linePath = `M ${xs[0]!.toFixed(2)} ${ys[0]!.toFixed(2)}`;
  for (let i = 0; i < count - 1; i += 1) {
    const x0 = xs[i]!;
    const y0 = ys[i]!;
    const x1 = xs[i + 1]!;
    const y1 = ys[i + 1]!;
    const cp1x = x0 + thirdStep;
    const cp1y = Math.min(plotBottom, Math.max(plotTop, y0 + tangents[i]! * thirdStep));
    const cp2x = x1 - thirdStep;
    const cp2y = Math.min(plotBottom, Math.max(plotTop, y1 - tangents[i + 1]! * thirdStep));
    linePath += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)} ${cp2x.toFixed(2)} ${cp2y.toFixed(2)} ${x1.toFixed(2)} ${y1.toFixed(2)}`;
  }

  const areaPath = `${linePath} L ${xs[count - 1]!.toFixed(2)} ${plotBottom} L ${xs[0]!.toFixed(2)} ${plotBottom} Z`;
  return { linePath, areaPath, stepX };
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
 * Extracts live character-estimated thinking vs output tokens and exact reported provider usage.
 */
export function extractProjectionOutputTotals(
  projection: Pick<OrchestrationV2ThreadProjection, "messages" | "turnItems" | "providerTurns">,
): ProjectionOutputTotals {
  let reasoningChars = 0;
  let outputChars = 0;

  for (const message of projection.messages) {
    if (message.role === "assistant") {
      outputChars += message.text.length;
    }
  }

  for (const item of projection.turnItems) {
    switch (item.type) {
      case "reasoning":
        reasoningChars += item.text.length;
        break;
      case "proposed_plan":
        outputChars += item.markdown.length;
        break;
      case "command_execution":
        outputChars += item.input.length;
        break;
      case "file_change":
        if (item.newStr !== undefined) {
          outputChars += item.newStr.length;
        } else if (item.diffStr !== undefined) {
          outputChars += item.diffStr.length;
        }
        break;
      case "dynamic_tool":
        outputChars += estimateUnknownInputChars(item.input);
        break;
      case "subagent":
        outputChars += item.prompt.length;
        if (item.childThreadId === null) {
          if (item.progress !== undefined) outputChars += item.progress.length;
          if (item.result !== null) outputChars += item.result.length;
        }
        break;
      default:
        break;
    }
  }

  let reportedTokens = 0;
  let reportedReasoningTokens = 0;
  for (const turn of projection.providerTurns) {
    const turnOutput = turn.turnTokenUsage?.outputTokens ?? 0;
    const liveReasoning = turn.tokenUsage?.reasoningOutputTokens ?? 0;
    const liveOutput = (turn.tokenUsage?.outputTokens ?? 0) + liveReasoning;
    reportedTokens += Math.max(turnOutput, liveOutput);
    reportedReasoningTokens += liveReasoning;
  }

  return {
    reasoningTokens: Math.round(reasoningChars / CHARS_PER_TOKEN),
    outputTokens: Math.round(outputChars / CHARS_PER_TOKEN),
    reportedTokens,
    reportedReasoningTokens,
  };
}

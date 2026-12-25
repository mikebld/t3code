import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2ThreadProjection } from "@t3tools/contracts/orchestrationV2";
import { ProviderDriverKind } from "@t3tools/contracts/providerInstance";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { describe, expect, it } from "vite-plus/test";

import {
  buildOutputMeterSnapshot,
  buildSmoothMeterPaths,
  computeNiceScaleMax,
  createOutputMeterState,
  createThreadOutputAccumulator,
  extractProjectionContextWindow,
  extractProjectionCurrentActivity,
  extractProjectionOutputTotals,
  formatCompactTokenCount,
  OUTPUT_METER_BUCKET_COUNT,
  reconcileThreadOutputSample,
  recordDriverTokens,
  recordThreadTokens,
} from "./agentOutputMeter.logic";

const ANTIGRAVITY = ProviderDriverKind.make("antigravity");
const CODEX = ProviderDriverKind.make("codex");

describe("agentOutputMeter.logic", () => {
  it("computes accurate steady-state tok/s, peak, thinking activity, and 60s window totals", () => {
    const state = createOutputMeterState();
    const baseMs = 1_000_000;

    // 100 tokens per 500ms bucket over 3 buckets = steady 200 tok/s
    recordDriverTokens(state, ANTIGRAVITY, 100, baseMs, "thinking");
    recordDriverTokens(state, ANTIGRAVITY, 100, baseMs + 500, "thinking");
    recordDriverTokens(state, ANTIGRAVITY, 100, baseMs + 1_000, "thinking");
    recordDriverTokens(state, CODEX, 50, baseMs - 10_000, "output");

    const snap = buildOutputMeterSnapshot(state, baseMs + 1_000, [ANTIGRAVITY, CODEX]);
    expect(snap.totalTokensInWindow).toBe(350);
    expect(snap.peakTokPerSec).toBe(200);
    expect(snap.series[0]!.driverKind).toBe(ANTIGRAVITY);
    expect(snap.series[0]!.currentTokPerSec).toBe(200);
    expect(snap.series[0]!.activity).toBe("thinking");
    expect(snap.series[0]!.points).toHaveLength(OUTPUT_METER_BUCKET_COUNT + 1);
    expect(snap.series[1]!.driverKind).toBe(CODEX);
    expect(snap.series[1]!.currentTokPerSec).toBe(0);
    expect(snap.series[1]!.activity).toBe("idle");
    expect(snap.series[1]!.totalTokensInWindow).toBe(50);
  });

  it("drops buckets older than 60 seconds and formats compact token counts", () => {
    const state = createOutputMeterState();
    recordDriverTokens(state, ANTIGRAVITY, 400, 10_000);

    const within = buildOutputMeterSnapshot(state, 50_000);
    expect(within.totalTokensInWindow).toBe(400);

    const expired = buildOutputMeterSnapshot(state, 80_000);
    expect(expired.totalTokensInWindow).toBe(0);

    expect(formatCompactTokenCount(0)).toBe("0");
    expect(formatCompactTokenCount(840)).toBe("840");
    expect(formatCompactTokenCount(2_340)).toBe("2.3K");
    expect(formatCompactTokenCount(14_600)).toBe("15K");
    expect(formatCompactTokenCount(1_250_000)).toBe("1.3M");
    expect(computeNiceScaleMax(0)).toBe(100);
    expect(computeNiceScaleMax(160)).toBe(200);
    expect(computeNiceScaleMax(343)).toBe(400);
  });

  it("separates streamed thinking tokens from output tokens and exact provider usage", () => {
    const projection = {
      messages: [
        { role: "user", text: "ignored user prompt ".repeat(50) },
        { role: "assistant", text: "a".repeat(400) },
      ],
      turnItems: [
        { type: "assistant_message", text: "a".repeat(400) },
        { type: "reasoning", text: "b".repeat(200) },
        { type: "proposed_plan", markdown: "c".repeat(200) },
        { type: "command_execution", input: "echo hello" },
      ],
      providerTurns: [{ tokenUsage: { outputTokens: 300, reasoningOutputTokens: 80 } }],
    } as unknown as Pick<
      OrchestrationV2ThreadProjection,
      "messages" | "turnItems" | "providerTurns"
    >;

    expect(extractProjectionOutputTotals(projection)).toEqual({
      reasoningTokens: 50,
      outputTokens: 153,
      reportedTokens: 380,
      reportedReasoningTokens: 80,
    });
  });

  it("reconciles live thinking and output deltas on long threads without double-counting", () => {
    const acc = createThreadOutputAccumulator();

    expect(
      reconcileThreadOutputSample(acc, {
        reasoningTokens: 10_000,
        outputTokens: 30_000,
        reportedTokens: 65_000,
        reportedReasoningTokens: 20_000,
      }),
    ).toEqual({ total: 0, reasoning: 0 });

    // Live thinking burst streams +200 reasoning tokens.
    expect(
      reconcileThreadOutputSample(acc, {
        reasoningTokens: 10_200,
        outputTokens: 30_000,
        reportedTokens: 65_000,
        reportedReasoningTokens: 20_000,
      }),
    ).toEqual({ total: 200, reasoning: 200 });

    // Reply streams +50 output tokens.
    expect(
      reconcileThreadOutputSample(acc, {
        reasoningTokens: 10_200,
        outputTokens: 30_050,
        reportedTokens: 65_000,
        reportedReasoningTokens: 20_000,
      }),
    ).toEqual({ total: 50, reasoning: 0 });

    // Provider reports +400 total (+350 reasoning) -> net top-up is +150, attributed to reasoning.
    expect(
      reconcileThreadOutputSample(acc, {
        reasoningTokens: 10_200,
        outputTokens: 30_050,
        reportedTokens: 65_400,
        reportedReasoningTokens: 20_350,
      }),
    ).toEqual({ total: 150, reasoning: 150 });
  });

  it("generates smooth monotone cubic Bezier curves clamped within plot bounds", () => {
    const { linePath, areaPath, stepX } = buildSmoothMeterPaths({
      points: [0, 0, 180, 90, 0, 200],
      scaleMax: 200,
      width: 200,
      plotTop: 12,
      plotBottom: 60,
    });

    expect(stepX).toBe(50);
    expect(linePath.startsWith("M -50.00 60.00 C")).toBe(true);
    expect(areaPath.endsWith("L 200.00 60 L -50.00 60 Z")).toBe(true);
    // Ensure no control point overshoots past plotBottom (60) or above plotTop (12).
    const coords = [...linePath.matchAll(/(-?\d+\.\d+) (\d+\.\d+)/g)].map((m) => Number(m[2]));
    for (const y of coords) {
      expect(y).toBeGreaterThanOrEqual(12);
      expect(y).toBeLessThanOrEqual(60);
    }
  });

  it("tracks per-thread tok/s, context window percent, and per-driver thread breakdown", () => {
    const state = createOutputMeterState();
    const envId = EnvironmentId.make("env-1");
    const refA = scopeThreadRef(envId, ThreadId.make("t-a"));
    const refB = scopeThreadRef(envId, ThreadId.make("t-b"));
    const baseMs = 2_000_000;

    recordThreadTokens(
      state,
      {
        threadKey: "env-1:t-a",
        threadRef: refA,
        title: "PR review",
        driverKind: ANTIGRAVITY,
        contextWindow: { usedTokens: 150_000, maxTokens: 200_000, usedPercentage: 75 },
      },
      100,
      baseMs,
      "output",
    );
    recordThreadTokens(
      state,
      {
        threadKey: "env-1:t-b",
        threadRef: refB,
        title: "Custom frontend",
        driverKind: ANTIGRAVITY,
        contextWindow: { usedTokens: 40_000, maxTokens: 200_000, usedPercentage: 20 },
      },
      40,
      baseMs,
      "thinking",
    );

    const snap = buildOutputMeterSnapshot(
      state,
      baseMs,
      [ANTIGRAVITY],
      new Set(["env-1:t-a", "env-1:t-b"]),
    );
    const breakdown = snap.threadsByDriver.get(ANTIGRAVITY) ?? [];
    expect(breakdown.map((t) => t.title)).toEqual(["PR review", "Custom frontend"]);
    expect(snap.threadMetricsByKey.get("env-1:t-a")?.contextWindow?.usedPercentage).toBe(75);
    expect(snap.threadMetricsByKey.get("env-1:t-b")?.activity).toBe("thinking");

    const ctx = extractProjectionContextWindow({
      thread: { activeProviderThreadId: "pt-1" },
      providerThreads: [{ id: "pt-1", contextUsage: { usedTokens: 50_000, maxTokens: 200_000 } }],
      providerTurns: [
        {
          providerThreadId: "pt-1",
          ordinal: 2,
          tokenUsage: { usedTokens: 160_000, maxTokens: 200_000 },
        },
      ],
    } as unknown as Pick<
      OrchestrationV2ThreadProjection,
      "thread" | "providerThreads" | "providerTurns"
    >);
    expect(ctx).toEqual({ usedTokens: 160_000, maxTokens: 200_000, usedPercentage: 80 });
  });

  it("extracts the latest active tool or phase without crossing into older turns", () => {
    const asProjection = (turnItems: unknown[]) =>
      ({ turnItems }) as Pick<OrchestrationV2ThreadProjection, "turnItems">;

    expect(
      extractProjectionCurrentActivity(
        asProjection([
          { type: "user_message", text: "Fix build" },
          { type: "command_execution", input: "vp test run --project unit" },
        ]),
      ),
    ).toBe("Running vp test run --project unit");

    expect(
      extractProjectionCurrentActivity(
        asProjection([
          { type: "user_message", text: "Edit file" },
          { type: "file_change", fileName: "/Users/Mihai/Documents/t3code/apps/web/Sidebar.tsx" },
        ]),
      ),
    ).toBe("Editing Sidebar.tsx");

    expect(
      extractProjectionCurrentActivity(
        asProjection([
          { type: "command_execution", input: "old command" },
          { type: "user_message", text: "New turn" },
        ]),
      ),
    ).toBeNull();
  });
});

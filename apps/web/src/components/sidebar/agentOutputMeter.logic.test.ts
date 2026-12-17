import { ProviderDriverKind, type OrchestrationV2ThreadProjection } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  buildOutputMeterSnapshot,
  computeNiceScaleMax,
  createOutputMeterState,
  extractProjectionOutputTokens,
  formatCompactTokenCount,
  OUTPUT_METER_BUCKET_COUNT,
  recordDriverTokens,
} from "./agentOutputMeter.logic";

const ANTIGRAVITY = ProviderDriverKind.make("antigravity");
const CODEX = ProviderDriverKind.make("codex");

describe("agentOutputMeter.logic", () => {
  it("computes accurate steady-state tok/s and 60s window totals across drivers", () => {
    const state = createOutputMeterState();
    const baseMs = 1_000_000;

    // 100 tokens per 500ms bucket over 3 buckets = steady 200 tok/s
    recordDriverTokens(state, ANTIGRAVITY, 100, baseMs);
    recordDriverTokens(state, ANTIGRAVITY, 100, baseMs + 500);
    recordDriverTokens(state, ANTIGRAVITY, 100, baseMs + 1_000);
    recordDriverTokens(state, CODEX, 50, baseMs - 10_000);

    const snap = buildOutputMeterSnapshot(state, baseMs + 1_000, [ANTIGRAVITY, CODEX]);
    expect(snap.totalTokensInWindow).toBe(350);
    expect(snap.series[0]!.driverKind).toBe(ANTIGRAVITY);
    expect(snap.series[0]!.currentTokPerSec).toBe(200);
    expect(snap.series[0]!.points).toHaveLength(OUTPUT_METER_BUCKET_COUNT);
    expect(snap.series[1]!.driverKind).toBe(CODEX);
    expect(snap.series[1]!.currentTokPerSec).toBe(0);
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

  it("estimates live output tokens from assistant messages, reasoning, and provider turn usage without double counting", () => {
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
      providerTurns: [{ tokenUsage: { outputTokens: 120, reasoningOutputTokens: 30 } }],
    } as unknown as Pick<
      OrchestrationV2ThreadProjection,
      "messages" | "turnItems" | "providerTurns"
    >;

    // 400 + 200 + 200 + 10 = 810 chars / 4 = 203 tokens > 150 reported
    expect(extractProjectionOutputTokens(projection)).toBe(203);

    const withHigherReported = {
      ...projection,
      providerTurns: [{ tokenUsage: { outputTokens: 300, reasoningOutputTokens: 80 } }],
    } as unknown as Pick<
      OrchestrationV2ThreadProjection,
      "messages" | "turnItems" | "providerTurns"
    >;

    expect(extractProjectionOutputTokens(withHigherReported)).toBe(380);
  });
});

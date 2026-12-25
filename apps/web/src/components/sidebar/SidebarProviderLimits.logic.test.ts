import type { LimitPool, LimitPoolWindow } from "@t3tools/shared/usageLimits";
import { ProviderDriverKind } from "@t3tools/contracts/providerInstance";
import { describe, expect, it } from "vite-plus/test";

import {
  buildSidebarProviderLimitRows,
  selectMostUrgentLimitWarning,
  sidebarLimitTone,
} from "./SidebarProviderLimits.logic";

function makeWindow(
  overrides: Partial<LimitPoolWindow> & Pick<LimitPoolWindow, "id" | "kind" | "label">,
): LimitPoolWindow {
  const remainingPercent = overrides.remainingPercent ?? 80;
  return {
    id: overrides.id,
    kind: overrides.kind,
    label: overrides.label,
    members: overrides.members ?? [],
    columns: overrides.columns ?? [],
    usedPercent: overrides.usedPercent ?? 100 - remainingPercent,
    remainingPercent,
    pace: overrides.pace ?? null,
    paceRemainingPercent: overrides.paceRemainingPercent ?? null,
    resets: overrides.resets ?? [],
  };
}

function makePool(driver: string, windows: readonly LimitPoolWindow[]): LimitPool {
  return {
    driver: ProviderDriverKind.make(driver),
    accounts: [],
    windows,
  };
}

describe("SidebarProviderLimits.logic", () => {
  it("picks base 5h and 7d inline meters for Claude while preserving extra windows", () => {
    const pool = makePool("claudeAgent", [
      makeWindow({ id: "five_hour", kind: "session", label: "Session", remainingPercent: 64 }),
      makeWindow({ id: "seven_day", kind: "weekly", label: "Weekly", remainingPercent: 82 }),
      makeWindow({
        id: "seven_day_sonnet",
        kind: "weekly",
        label: "Weekly · Sonnet",
        remainingPercent: 45,
      }),
    ]);

    const rows = buildSidebarProviderLimitRows([pool]);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.meters.map((m) => [m.shortLabel, m.window.remainingPercent])).toEqual([
      ["5h", 64],
      ["7d", 82],
    ]);
    expect(rows[0]!.allWindows).toHaveLength(3);
  });

  it("picks the tightest window per model group for Antigravity", () => {
    const pool = makePool("antigravity", [
      makeWindow({
        id: "gemini-5h",
        kind: "session",
        label: "Gemini Models · 5-hour",
        remainingPercent: 90,
      }),
      makeWindow({
        id: "gemini-weekly",
        kind: "weekly",
        label: "Gemini Models · Weekly",
        remainingPercent: 42,
      }),
      makeWindow({
        id: "3p-5h",
        kind: "session",
        label: "Claude and GPT models · 5-hour",
        remainingPercent: 18,
      }),
      makeWindow({
        id: "3p-weekly",
        kind: "weekly",
        label: "Claude and GPT models · Weekly",
        remainingPercent: 75,
      }),
    ]);

    const rows = buildSidebarProviderLimitRows([pool]);
    expect(rows).toHaveLength(1);
    expect(
      rows[0]!.meters.map((m) => [m.shortLabel, m.window.id, m.window.remainingPercent]),
    ).toEqual([
      ["Gem", "gemini-weekly", 42],
      ["3P", "3p-5h", 18],
    ]);
    expect(rows[0]!.allWindows).toHaveLength(4);
  });

  it("maps Cursor windows to concise Auto and API meters", () => {
    const pool = makePool("cursor", [
      makeWindow({
        id: "totalPercentUsed",
        kind: "monthly",
        label: "Overall",
        remainingPercent: 70,
      }),
      makeWindow({
        id: "autoPercentUsed",
        kind: "monthly",
        label: "Cursor Models",
        remainingPercent: 85,
      }),
      makeWindow({
        id: "apiPercentUsed",
        kind: "monthly",
        label: "Other Models",
        remainingPercent: 55,
      }),
    ]);

    const rows = buildSidebarProviderLimitRows([pool]);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.meters.map((m) => [m.shortLabel, m.window.remainingPercent])).toEqual([
      ["Auto", 85],
      ["API", 55],
    ]);
  });

  it("drops pools with no displayable windows", () => {
    expect(buildSidebarProviderLimitRows([makePool("codex", [])])).toEqual([]);
  });

  it("classifies remaining percent into error, warning, or neutral tone", () => {
    expect(sidebarLimitTone(0)).toBe("error");
    expect(sidebarLimitTone(10)).toBe("error");
    expect(sidebarLimitTone(11)).toBe("warning");
    expect(sidebarLimitTone(20)).toBe("warning");
    expect(sidebarLimitTone(21)).toBeNull();
  });

  it("picks the single tightest warning/error limit window across providers", () => {
    const calmPool = makePool("codex", [
      makeWindow({ id: "5h", kind: "session", label: "5h", remainingPercent: 60 }),
    ]);
    const warnPool = makePool("claudeAgent", [
      makeWindow({ id: "5h", kind: "session", label: "Session", remainingPercent: 18 }),
      makeWindow({ id: "7d", kind: "weekly", label: "Weekly", remainingPercent: 72 }),
    ]);
    const errPool = makePool("antigravity", [
      makeWindow({ id: "3p-5h", kind: "session", label: "Claude · 5h", remainingPercent: 8 }),
    ]);

    expect(selectMostUrgentLimitWarning(buildSidebarProviderLimitRows([calmPool]))).toBeNull();
    const urgent = selectMostUrgentLimitWarning(
      buildSidebarProviderLimitRows([calmPool, warnPool, errPool]),
    );
    expect(urgent?.driver).toBe(ProviderDriverKind.make("antigravity"));
    expect(urgent?.tone).toBe("error");
    expect(urgent?.window.remainingPercent).toBe(8);
  });
});

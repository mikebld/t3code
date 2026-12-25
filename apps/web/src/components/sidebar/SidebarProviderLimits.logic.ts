import type { ServerProvider } from "@t3tools/contracts/server";
import {
  displayLimitWindows,
  type LimitPool,
  type LimitPoolWindow,
} from "@t3tools/shared/usageLimits";
import { msg, type useMessages } from "gt-react";

type MessageResolver = ReturnType<typeof useMessages>;
const identityMessage = ((text: string) => text) as MessageResolver;

export type SidebarLimitTone = "error" | "warning" | null;

export interface SidebarLimitMeter {
  readonly key: string;
  readonly shortLabel: string;
  readonly window: LimitPoolWindow;
}

export interface SidebarProviderLimitRow {
  readonly pool: LimitPool;
  readonly meters: readonly SidebarLimitMeter[];
  readonly allWindows: readonly LimitPoolWindow[];
}

export function sidebarLimitTone(remainingPercent: number): SidebarLimitTone {
  if (remainingPercent <= 10) return "error";
  if (remainingPercent <= 20) return "warning";
  return null;
}

function defaultWindowShortLabel(window: LimitPoolWindow): string {
  const durationMins = window.members[0]?.window.windowDurationMins;
  if (durationMins !== undefined && durationMins > 0) {
    if (durationMins % (24 * 60) === 0) return `${durationMins / (24 * 60)}d`;
    if (durationMins % 60 === 0) return `${durationMins / 60}h`;
  }
  switch (window.kind) {
    case "session":
      return "5h";
    case "weekly":
      return "7d";
    case "monthly":
      return "30d";
    default:
      return window.label.slice(0, 4);
  }
}

function cursorWindowShortLabel(window: LimitPoolWindow, m: MessageResolver): string {
  switch (window.id) {
    case "autoPercentUsed":
      return m(msg("Auto"));
    case "apiPercentUsed":
      return "API";
    case "totalPercentUsed":
      return m(msg("Plan"));
    default:
      return defaultWindowShortLabel(window);
  }
}

function antigravityGroupInfo(
  window: LimitPoolWindow,
  m: MessageResolver,
): {
  readonly key: string;
  readonly shortLabel: string;
} {
  const idLower = window.id.toLowerCase();
  const labelLower = window.label.toLowerCase();
  if (idLower.startsWith("gemini-") || labelLower.startsWith("gemini")) {
    // oxlint-disable-next-line t3code/no-untranslated-copy -- Gemini model family abbreviation
    return { key: "gemini", shortLabel: "Gem" };
  }
  if (
    idLower.startsWith("3p-") ||
    labelLower.startsWith("claude") ||
    labelLower.startsWith("gpt")
  ) {
    return { key: "3p", shortLabel: "3P" };
  }
  const separator = window.label.indexOf(" · ");
  const prefix = separator > 0 ? window.label.slice(0, separator).trim() : window.label;
  return {
    key: prefix.toLowerCase(),
    shortLabel: prefix.slice(0, 3) || m(msg("Lim")),
  };
}

function selectInlineMeters(
  driver: ServerProvider["driver"],
  windows: readonly LimitPoolWindow[],
  m: MessageResolver,
): readonly SidebarLimitMeter[] {
  if (driver === "cursor") {
    return windows.slice(0, 2).map((window) => ({
      key: `${window.kind}:${window.id}`,
      shortLabel: cursorWindowShortLabel(window, m),
      window,
    }));
  }

  if (driver === "antigravity") {
    const groups = new Map<string, { readonly shortLabel: string; window: LimitPoolWindow }>();
    for (const window of windows) {
      const group = antigravityGroupInfo(window, m);
      const existing = groups.get(group.key);
      if (!existing || window.remainingPercent < existing.window.remainingPercent) {
        groups.set(group.key, { shortLabel: group.shortLabel, window });
      }
    }
    if (groups.size >= 2) {
      return [...groups.entries()].slice(0, 2).map(([groupKey, entry]) => ({
        key: `${groupKey}:${entry.window.id}`,
        shortLabel: entry.shortLabel,
        window: entry.window,
      }));
    }
  }

  const picked: LimitPoolWindow[] = [];
  const primarySession = windows.find((window) => window.kind === "session");
  if (primarySession) picked.push(primarySession);

  // Prefer base weekly window (e.g. "Weekly") over model-specific sub-windows ("Weekly · Sonnet").
  const weeklyWindows = windows.filter((window) => window.kind === "weekly");
  const primaryWeekly =
    weeklyWindows.find((window) => !window.label.includes("·")) ?? weeklyWindows[0];
  if (primaryWeekly) picked.push(primaryWeekly);

  for (const window of windows) {
    if (picked.length >= 2) break;
    if (!picked.includes(window)) picked.push(window);
  }

  return picked.map((window) => ({
    key: `${window.kind}:${window.id}`,
    shortLabel: defaultWindowShortLabel(window),
    window,
  }));
}

export function buildSidebarProviderLimitRows(
  pools: readonly LimitPool[],
  m: MessageResolver = identityMessage,
): readonly SidebarProviderLimitRow[] {
  return pools.flatMap((pool) => {
    const allWindows = displayLimitWindows(pool);
    if (allWindows.length === 0) return [];
    return [
      {
        pool,
        meters: selectInlineMeters(pool.driver, allWindows, m),
        allWindows,
      },
    ];
  });
}

export interface UrgentLimitWarning {
  readonly driver: ServerProvider["driver"];
  readonly shortLabel: string;
  readonly window: LimitPoolWindow;
  readonly tone: Exclude<SidebarLimitTone, null>;
}

/**
 * Picks the single lowest-headroom provider limit window at warning (<= 20%) or error (<= 10%),
 * or null when every provider has comfortable quota left.
 */
export function selectMostUrgentLimitWarning(
  rows: readonly SidebarProviderLimitRow[],
): UrgentLimitWarning | null {
  let best: UrgentLimitWarning | null = null;
  for (const row of rows) {
    for (const meter of row.meters) {
      const tone = sidebarLimitTone(meter.window.remainingPercent);
      if (tone === null) continue;
      if (best === null || meter.window.remainingPercent < best.window.remainingPercent) {
        best = {
          driver: row.pool.driver,
          shortLabel: meter.shortLabel,
          window: meter.window,
          tone,
        };
      }
    }
  }
  return best;
}

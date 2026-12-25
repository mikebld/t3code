/*
 * Adapted from refurnish (https://github.com/maria-rcks/refurnish), MIT License.
 * Copyright (c) 2026 T3 Tools Inc.
 * Copyright (c) 2026 maria-rcks
 */
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type {
  ServerProviderUsageWindow,
  UsageLimitSourceSnapshots,
} from "@t3tools/contracts/providerUsageLimits";
import type { ServerProvider } from "@t3tools/contracts/server";
import type { LimitPoolWindow } from "@t3tools/shared/usageLimits";
import { limitsNotice } from "@t3tools/shared/usageLimitsCopy";

import { limitReading } from "./ThreadDetailsUsage";
import { resolveThreadDetailsLimits, resolveThreadHttpQuotas } from "./ThreadDetailsUsage.logic";

export type LimitReading = ReturnType<typeof limitReading>;
type LimitWindow = LimitReading["window"];

const ownWindow = (window: ServerProviderUsageWindow | LimitPoolWindow) =>
  "members" in window ? window.members[0]?.window : window;

/** Whether a window binds this model: the rules `exhaustedUsageWindow` blocks a send by. */
function windowBindsModel(
  { id, modelIds, providerIds }: ServerProviderUsageWindow,
  provider: ServerProvider,
  model: string,
) {
  if (modelIds && !modelIds.includes(model)) return false;
  if (providerIds && !providerIds.includes(model.split("/")[0] ?? "")) return false;
  switch (provider.driver) {
    case "cursor":
      return (
        id === (/^(auto|default|grok|composer)/.test(model) ? "autoPercentUsed" : "apiPercentUsed")
      );
    case "antigravity": {
      const slug = provider.models.find((entry) => entry.aliases?.includes(model))?.slug ?? model;
      const family = slug.match(/^(gemini|claude|gpt)-/)?.[1];
      const pool = id.match(/^(gemini|3p)-/)?.[1];
      return !pool || !family || (pool === "gemini") === (family === "gemini");
    }
    case "codex":
      return (
        id !== "individual" ||
        !provider.usageLimits?.windows.some(
          (window) => window.id === "primary" || window.id === "secondary",
        )
      );
    case "opencode":
      return !id.startsWith("go_") || model.startsWith("opencode-go/");
    default:
      return true;
  }
}

/** The lowest of the limits that bind this model, from the ones the thread details panel shows. */
export function tightestLimit(input: {
  readonly instanceId: ProviderInstanceId;
  readonly model: string;
  readonly providers: readonly ServerProvider[];
  readonly sources: UsageLimitSourceSnapshots;
  readonly now: number;
  readonly showUsed: boolean;
}): LimitReading | null {
  const { instanceId, model, providers, sources, now, showUsed } = input;
  const provider = providers.find((entry) => entry.instanceId === instanceId);
  if (!provider) return null;
  const resolved = resolveThreadDetailsLimits(instanceId, model, providers, sources, now);
  const own: readonly LimitWindow[] =
    resolved?.kind === "pool"
      ? resolved.windows
      : resolved && limitsNotice(resolved.limits) === null
        ? resolved.limits.windows
        : [];
  const quotas = resolveThreadHttpQuotas(instanceId, sources).map((quota) => quota.window);
  let tightest: LimitReading | null = null;
  for (const window of [...own, ...quotas]) {
    const account = ownWindow(window);
    if (!account || !windowBindsModel(account, provider, model)) continue;
    const reading = limitReading(window, now, showUsed);
    if (tightest === null || reading.left < tightest.left) tightest = reading;
  }
  return tightest;
}

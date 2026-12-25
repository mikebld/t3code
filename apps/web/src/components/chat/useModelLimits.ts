/*
 * Adapted from refurnish (https://github.com/maria-rcks/refurnish), MIT License.
 * Copyright (c) 2026 T3 Tools Inc.
 * Copyright (c) 2026 maria-rcks
 */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { UsageLimitSourceSnapshots } from "@t3tools/contracts/providerUsageLimits";
import type { ServerProvider } from "@t3tools/contracts/server";

import { useGT } from "gt-react";

import { useNowMinute } from "../../hooks/useNowMinute";
import { useClientSettings } from "../../hooks/useSettings";
import { useServerConfigs } from "../../state/entities";
import { useEnvironmentProviders } from "../../state/environments";
import { type LimitReading, tightestLimit } from "./modelLimits.logic";

const EMPTY_PROVIDERS: readonly ServerProvider[] = [];
const EMPTY_SOURCES: UsageLimitSourceSnapshots = [];

/** Reads each model's tightest limit from what the server already pushed; it sends no requests. */
export function useModelLimits(environmentId: EnvironmentId | null) {
  const gt = useGT();
  const providersByEnvironment = useEnvironmentProviders();
  const configs = useServerConfigs();
  const showUsed = useClientSettings((settings) => settings.usageLimitsShowUsed);
  const now = Date.parse(`${useNowMinute()}:00Z`);
  const providers = (environmentId && providersByEnvironment.get(environmentId)) || EMPTY_PROVIDERS;
  const sources = (environmentId && configs.get(environmentId)?.usageLimitSources) || EMPTY_SOURCES;
  return {
    now,
    percentLabel: ({ displayed }: LimitReading) =>
      showUsed ? gt`${{ used: displayed }}% used` : gt`${{ left: displayed }}% left`,
    read: (instanceId: ProviderInstanceId, model: string) =>
      tightestLimit({ instanceId, model, providers, sources, now, showUsed }),
  };
}

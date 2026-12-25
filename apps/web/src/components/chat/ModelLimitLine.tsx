/*
 * Adapted from refurnish (https://github.com/maria-rcks/refurnish), MIT License.
 * Copyright (c) 2026 T3 Tools Inc.
 * Copyright (c) 2026 maria-rcks
 */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { formatResetsIn } from "@t3tools/shared/usageLimitsCopy";
import { useMessages } from "gt-react";

import { cn } from "~/lib/utils";
import { limitValueColor } from "./ThreadDetailsUsage";
import { useModelLimits } from "./useModelLimits";

/** The selected model's tightest limit and its reset, under the model list. */
export function ModelLimitLine(props: {
  environmentId: EnvironmentId | null;
  instanceId: ProviderInstanceId;
  model: string;
}) {
  const m = useMessages();
  const limits = useModelLimits(props.environmentId);
  const limit = limits.read(props.instanceId, props.model);
  if (limit === null) return null;
  const resetWindow = "members" in limit.window ? limit.next?.member.window : limit.window;
  const resets = resetWindow ? formatResetsIn(resetWindow, limits.now, m) : null;
  return (
    // No intrinsic width, so a long line never widens the picker.
    <p className="w-0 min-w-full truncate border-t px-3 py-2 text-xs text-muted-foreground">
      {limit.window.label}{" "}
      <span className={cn("tabular-nums", limit.tone && limitValueColor(limit.tone))}>
        {limits.percentLabel(limit)}
      </span>
      {resets ? ` · ${resets}` : null}
    </p>
  );
}

import { Spinner } from "~/components/ui/spinner";
import { useNavigate } from "@tanstack/react-router";
import { useAtomValue } from "@effect/atom-react";
import type { ServerProvider } from "@t3tools/contracts/server";
import { CircleCheckIcon, DownloadIcon, TriangleAlertIcon, XIcon } from "lucide-react";
import { T, useGT, useMessages } from "gt-react";
import { useEffect, useEffectEvent, useState, type CSSProperties } from "react";

import {
  primaryServerProvidersAtom,
  primaryServerProvidersIgnoringCheckedAtAtom,
} from "../../state/server";
import {
  getProviderUpdateSidebarPillView,
  type ProviderUpdateSidebarPillView,
} from "../ProviderUpdateLaunchNotification.logic";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

// Matches the pill's `duration-180` class.
const PROVIDER_UPDATE_PILL_EXIT_MS = 180;

const PROVIDER_UPDATE_PILL_STYLES = {
  loading:
    "border-sidebar-border/80 bg-sidebar-control-surface/90 text-sidebar-foreground group-has-[button[data-provider-update-main]:hover]/provider-update:bg-sidebar-row-hover",
  success:
    "border-sidebar-border/80 bg-sidebar-control-surface/90 text-sidebar-foreground group-has-[button[data-provider-update-main]:hover]/provider-update:bg-sidebar-row-hover",
  warning:
    "border-warning/25 bg-sidebar-control-surface/90 bg-linear-to-r from-warning/10 via-warning/4 to-transparent text-sidebar-foreground group-has-[button[data-provider-update-main]:hover]/provider-update:border-warning/40 group-has-[button[data-provider-update-main]:hover]/provider-update:from-warning/16",
  error:
    "border-error/30 bg-sidebar-control-surface/90 bg-linear-to-r from-error/12 via-error/5 to-transparent text-sidebar-foreground group-has-[button[data-provider-update-main]:hover]/provider-update:border-error/45 group-has-[button[data-provider-update-main]:hover]/provider-update:from-error/18",
} as const;

const PROVIDER_UPDATE_PILL_ICON_BADGE_STYLES = {
  warning: "bg-warning/14 text-warning ring-warning/25",
  error: "bg-error/14 text-error ring-error/30",
} as const;

const PROVIDER_UPDATE_PILL_PROGRESS_STYLES = {
  success: "bg-foreground/8",
  warning: "bg-warning/14",
  error: "bg-destructive/14",
} as const;

function latestProviderCheckedAt(
  providers: ReadonlyArray<Pick<ServerProvider, "checkedAt">>,
): string | undefined {
  return providers.reduce<string | undefined>(
    (latest, provider) =>
      latest === undefined || provider.checkedAt > latest ? provider.checkedAt : latest,
    undefined,
  );
}

export function SidebarProviderUpdatePill() {
  const gt = useGT();
  const messages = useMessages();
  const navigate = useNavigate();
  const [dismissedKeys, setDismissedKeys] = useState<ReadonlySet<string>>(() => new Set());
  const [renderedView, setRenderedView] = useState<ProviderUpdateSidebarPillView | null>(null);
  const [pendingView, setPendingView] = useState<ProviderUpdateSidebarPillView | null>(null);
  const [exitingKey, setExitingKey] = useState<string | null>(null);
  const [dismissAfterExitKeys, setDismissAfterExitKeys] = useState<ReadonlyArray<string>>([]);
  const [visibleAfterIso, setVisibleAfterIso] = useState<string | undefined>();
  // Read live check times once to seed the visibility cutoff, then ignore check-time-only pushes.
  const providers = useAtomValue(
    visibleAfterIso === undefined
      ? primaryServerProvidersAtom
      : primaryServerProvidersIgnoringCheckedAtAtom,
  );
  const effectiveVisibleAfterIso = visibleAfterIso ?? latestProviderCheckedAt(providers);
  const view = getProviderUpdateSidebarPillView(
    providers,
    {
      ...(effectiveVisibleAfterIso !== undefined
        ? { visibleAfterIso: effectiveVisibleAfterIso }
        : {}),
      dismissedKeys,
    },
    messages,
  );

  if (visibleAfterIso === undefined && effectiveVisibleAfterIso !== undefined) {
    setVisibleAfterIso(effectiveVisibleAfterIso);
  }

  const openProviderSettings = () => {
    void navigate({ to: "/settings/providers" });
  };
  const displayedView = renderedView?.key === view?.key ? view : (renderedView ?? view);
  const dismissAfterVisibleMs = displayedView?.dismissAfterVisibleMs;
  const viewKey = displayedView?.key ?? null;
  const showDismissProgress =
    dismissAfterVisibleMs !== undefined &&
    displayedView?.tone !== "loading" &&
    exitingKey !== viewKey;

  const startExit = (
    key: string,
    nextView: ProviderUpdateSidebarPillView | null,
    dismissKeys: ReadonlyArray<string> = [],
  ) => {
    if (exitingKey === key) {
      return;
    }
    setPendingView(nextView);
    setExitingKey(key);
    setDismissAfterExitKeys(dismissKeys);
  };

  if (exitingKey === null) {
    if (!renderedView) {
      if (view) {
        setRenderedView(view);
      }
    } else if (!view) {
      startExit(renderedView.key, null);
    } else if (view.key !== renderedView.key) {
      startExit(renderedView.key, view);
    }
  }

  const exitAfterVisible = useEffectEvent((key: string) =>
    startExit(key, null, displayedView?.dismissKeys),
  );

  const finishExit = useEffectEvent(() => {
    if (dismissAfterExitKeys.length > 0) {
      setDismissedKeys((previous) => new Set([...previous, ...dismissAfterExitKeys]));
    }
    setRenderedView(pendingView);
    setPendingView(null);
    setExitingKey(null);
    setDismissAfterExitKeys([]);
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- fallback timer that finishes the exit if the CSS transition never ends
  useEffect(() => {
    if (exitingKey === null) return;
    // A cancelled or skipped CSS transition must not keep a hidden spinner mounted.
    const timeoutId = window.setTimeout(finishExit, PROVIDER_UPDATE_PILL_EXIT_MS);
    return () => window.clearTimeout(timeoutId);
  }, [exitingKey]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- timer that dismisses the pill after it has been visible for dismissAfterVisibleMs
  useEffect(() => {
    if (!dismissAfterVisibleMs || !viewKey) {
      return;
    }
    if (exitingKey === viewKey) {
      return;
    }
    const timeoutId = window.setTimeout(() => {
      exitAfterVisible(viewKey);
    }, dismissAfterVisibleMs);

    return () => window.clearTimeout(timeoutId);
  }, [dismissAfterVisibleMs, exitingKey, viewKey]);

  if (!displayedView) {
    return null;
  }

  const isAlertTone = displayedView.tone === "warning" || displayedView.tone === "error";
  const showInlineDescription =
    isAlertTone &&
    displayedView.description.trim().length > 0 &&
    displayedView.description.trim() !== displayedView.title.trim();

  return (
    <div
      className={`group/provider-update relative mx-(--sidebar-row-content-inset) flex min-h-7 shrink-0 overflow-hidden rounded-xl border text-2xs leading-4 font-medium shadow-xs/5 backdrop-blur-xs transform-gpu transition-all duration-180 ease-drawer will-change-transform ${
        isAlertTone ? "items-start" : "items-center"
      } ${PROVIDER_UPDATE_PILL_STYLES[displayedView.tone]} ${
        exitingKey === displayedView.key
          ? "pointer-events-none translate-y-1.5 opacity-0"
          : "translate-y-0 opacity-100"
      }`}
    >
      {showDismissProgress ? (
        <div
          key={displayedView.key}
          aria-hidden="true"
          className={`pointer-events-none absolute inset-y-0 left-0 w-full origin-left scale-x-0 transition-transform duration-(--provider-update-pill-dismiss-ms) ease-linear starting:scale-x-100 border-r border-current/15 inset-shadow-2xs inset-shadow-white/8 ${
            PROVIDER_UPDATE_PILL_PROGRESS_STYLES[displayedView.tone]
          }`}
          style={
            {
              "--provider-update-pill-dismiss-ms": `${dismissAfterVisibleMs}ms`,
            } as CSSProperties
          }
        />
      ) : null}
      <div className="pointer-events-none absolute inset-0 rounded-xl transition-colors" />
      <SharedTooltipTrigger
        render={
          <button
            type="button"
            aria-label={displayedView.description}
            data-provider-update-main
            className={`relative z-[1] flex min-w-0 flex-1 cursor-pointer text-left outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${
              isAlertTone ? "items-start gap-2.5 px-2.5 py-2" : "items-center gap-2 px-2.5 py-1.5"
            }`}
            onClick={openProviderSettings}
          >
            {displayedView.tone === "loading" ? (
              <Spinner size="sm" className="shrink-0" />
            ) : displayedView.tone === "success" ? (
              <CircleCheckIcon className="size-3.5 shrink-0 text-success" />
            ) : (
              <span
                aria-hidden="true"
                className={`mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-md ring-1 ring-inset ${
                  PROVIDER_UPDATE_PILL_ICON_BADGE_STYLES[displayedView.tone]
                }`}
              >
                {displayedView.tone === "error" ? (
                  <TriangleAlertIcon className="size-3.5 shrink-0" />
                ) : (
                  <DownloadIcon className="size-3.5 shrink-0" />
                )}
              </span>
            )}
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span
                className={`min-w-0 wrap-break-word ${
                  isAlertTone ? "text-xs leading-4 font-medium text-sidebar-foreground" : ""
                }`}
              >
                {displayedView.title}
              </span>
              {showInlineDescription ? (
                <span className="line-clamp-2 min-w-0 text-2xs leading-tight font-normal text-muted-foreground">
                  {displayedView.description}
                </span>
              ) : null}
            </span>
          </button>
        }
        label={displayedView.description}
      />
      {displayedView.dismissible && (
        <SharedTooltipTrigger
          render={
            <button
              type="button"
              aria-label={gt`Dismiss provider update notice`}
              className={`relative z-[1] flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground opacity-70 outline-none hover:bg-sidebar-row-hover hover:text-sidebar-foreground hover:opacity-100 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${
                isAlertTone ? "mt-1.5 mr-1.5" : "mr-1"
              }`}
              onClick={() => startExit(displayedView.key, null, displayedView.dismissKeys)}
            >
              <XIcon className="size-3.5 shrink-0" />
            </button>
          }
          label={
            <>
              <T>Dismiss until provider status changes</T>
            </>
          }
        />
      )}
    </div>
  );
}

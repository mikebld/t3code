import { useGT } from "gt-react";
import { memo, useEffect, useState, type MouseEvent as ReactMouseEvent } from "react";

import { cn } from "../../lib/utils";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { formatFlipClockParts, msUntilNextSecond } from "./SidebarFlipClock.logic";

const SHOW_SECONDS_STORAGE_KEY = "t3code:sidebar-flip-clock-seconds";
const USE_24H_STORAGE_KEY = "t3code:sidebar-flip-clock-24h";

function readStoredBoolean(key: string, fallback: boolean): boolean {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === "true") return true;
    if (raw === "false") return false;
  } catch {
    // Ignore storage errors.
  }
  return fallback;
}

function writeStoredBoolean(key: string, value: boolean): void {
  try {
    window.localStorage.setItem(key, value ? "true" : "false");
  } catch {
    // Ignore storage errors.
  }
}

const FlipUnitTile = memo(function FlipUnitTile({
  value,
  badge,
  compact = false,
}: {
  readonly value: string;
  readonly badge?: "AM" | "PM" | null;
  readonly compact?: boolean;
}) {
  const [transition, setTransition] = useState<{
    readonly current: string;
    readonly previous: string;
    readonly flipId: number;
  }>({
    current: value,
    previous: value,
    flipId: 0,
  });

  if (value !== transition.current) {
    setTransition({
      current: value,
      previous: transition.current,
      flipId: transition.flipId + 1,
    });
  }

  const handleFlipEnd = () => {
    setTransition((state) =>
      state.previous === state.current
        ? state
        : { current: state.current, previous: state.current, flipId: state.flipId },
    );
  };

  const isFlipping = transition.flipId > 0 && transition.previous !== transition.current;
  const textClass = compact
    ? "text-xs font-normal tracking-tight tabular-nums leading-none"
    : "text-base font-light tracking-tight tabular-nums leading-none";
  const tileSizeClass = compact ? "h-5 w-5.5" : "h-6.5 w-7";

  return (
    <span
      className={cn(
        "flip-clock-card relative inline-block shrink-0 select-none overflow-hidden rounded-md border border-white/12 bg-black/22 backdrop-blur-md",
        tileSizeClass,
      )}
    >
      {/* Static upper half: reveals the incoming value as the top flap falls away */}
      <span
        aria-hidden="true"
        className="absolute inset-x-0 top-0 h-1/2 overflow-hidden bg-gradient-to-b from-white/10 to-transparent"
      >
        <span
          className={cn(
            "flex h-[200%] w-full items-center justify-center text-white/95 drop-shadow-xs",
            textClass,
          )}
        >
          {transition.current}
        </span>
      </span>

      {/* Static lower half: holds the previous value until the unfolding bottom flap lands */}
      <span
        aria-hidden="true"
        className="absolute inset-x-0 bottom-0 h-1/2 overflow-hidden bg-gradient-to-b from-black/18 to-transparent"
      >
        <span
          className={cn(
            "flex h-[200%] w-full -translate-y-1/2 items-center justify-center text-white/88 drop-shadow-xs",
            textClass,
          )}
        >
          {isFlipping ? transition.previous : transition.current}
        </span>
      </span>

      {/* Animated falling top flap (previous value) + unfolding bottom flap (current value) */}
      {isFlipping ? (
        <span key={transition.flipId} aria-hidden="true" className="pointer-events-none contents">
          <span className="flip-clock-top-flap absolute inset-x-0 top-0 z-10 h-1/2 overflow-hidden bg-black/55 backdrop-blur-md">
            <span className="absolute inset-0 bg-gradient-to-b from-white/10 to-transparent" />
            <span
              className={cn(
                "relative flex h-[200%] w-full items-center justify-center text-white/95",
                textClass,
              )}
            >
              {transition.previous}
            </span>
          </span>
          <span
            onAnimationEnd={handleFlipEnd}
            className="flip-clock-bottom-flap absolute inset-x-0 bottom-0 z-10 h-1/2 overflow-hidden bg-black/55 backdrop-blur-md"
          >
            <span className="absolute inset-0 bg-gradient-to-b from-black/20 to-transparent" />
            <span
              className={cn(
                "relative flex h-[200%] w-full -translate-y-1/2 items-center justify-center text-white/90",
                textClass,
              )}
            >
              {transition.current}
            </span>
          </span>
        </span>
      ) : null}

      {/* Delicate center split seam */}
      <span
        aria-hidden="true"
        className="flip-clock-seam pointer-events-none absolute inset-x-0 top-1/2 z-20 h-px -translate-y-1/2 bg-black/38"
      />

      {badge ? (
        <span className="pointer-events-none absolute top-0.5 left-0.5 z-20 text-5xs leading-none font-medium text-white/60">
          {badge}
        </span>
      ) : null}
    </span>
  );
});

export const SidebarFlipClock = memo(function SidebarFlipClock() {
  const gt = useGT();
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [showSeconds, setShowSeconds] = useState(() =>
    readStoredBoolean(SHOW_SECONDS_STORAGE_KEY, false),
  );
  const [use24Hour, setUse24Hour] = useState(() => readStoredBoolean(USE_24H_STORAGE_KEY, true));

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- aligns wall-clock updates to the exact second boundary
  useEffect(() => {
    let timerId: number | null = null;
    const scheduleNext = () => {
      const delay = msUntilNextSecond(Date.now());
      timerId = window.setTimeout(() => {
        setNowMs(Date.now());
        scheduleNext();
      }, delay);
    };
    scheduleNext();
    return () => {
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, []);

  const date = new Date(nowMs);
  const parts = formatFlipClockParts(date, use24Hour);

  const dateLabel = new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(date);

  const timeFullLabel = `${parts.hours}:${parts.minutes}:${parts.seconds}${parts.period ? ` ${parts.period}` : ""}`;
  const tooltipLabel = `${dateLabel} · ${timeFullLabel} · ${
    showSeconds
      ? gt`Click to hide seconds, right-click for 12h/24h`
      : gt`Click for live seconds, right-click for 12h/24h`
  }`;

  const handleClick = (event: ReactMouseEvent<HTMLButtonElement>) => {
    if (event.altKey) {
      setUse24Hour((current) => {
        const next = !current;
        writeStoredBoolean(USE_24H_STORAGE_KEY, next);
        return next;
      });
      return;
    }
    setShowSeconds((current) => {
      const next = !current;
      writeStoredBoolean(SHOW_SECONDS_STORAGE_KEY, next);
      return next;
    });
  };

  const handleContextMenu = (event: ReactMouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    setUse24Hour((current) => {
      const next = !current;
      writeStoredBoolean(USE_24H_STORAGE_KEY, next);
      return next;
    });
  };

  return (
    <SharedTooltipTrigger
      render={
        <button
          type="button"
          data-sidebar-flip-clock
          aria-label={`${dateLabel} ${timeFullLabel}`}
          onClick={handleClick}
          onContextMenu={handleContextMenu}
          className="group -mr-1 inline-flex shrink-0 cursor-pointer flex-col items-end gap-0.5 rounded-lg px-1 py-0.5 transition-colors outline-hidden ring-ring [-webkit-app-region:no-drag] hover:bg-white/8 focus-visible:ring-2 focus-visible:ring-inset"
        />
      }
      label={tooltipLabel}
      side="bottom"
      align="end"
    >
      <span className="inline-flex items-center gap-0.5">
        <FlipUnitTile value={parts.hours} badge={parts.period} />
        <span
          aria-hidden="true"
          className="flex flex-col items-center justify-center gap-0.5 px-px"
        >
          <span
            className={cn(
              "size-0.5 rounded-full bg-white transition-opacity duration-300",
              parts.colonLit ? "opacity-80" : "opacity-25",
            )}
          />
          <span
            className={cn(
              "size-0.5 rounded-full bg-white transition-opacity duration-300",
              parts.colonLit ? "opacity-80" : "opacity-25",
            )}
          />
        </span>
        <FlipUnitTile value={parts.minutes} />
        {showSeconds ? (
          <span className="ml-0.5 flex items-end self-end">
            <FlipUnitTile value={parts.seconds} compact />
          </span>
        ) : null}
      </span>
      <span className="text-3xs leading-none text-white/55 tabular-nums drop-shadow-xs">
        {dateLabel}
      </span>
    </SharedTooltipTrigger>
  );
});

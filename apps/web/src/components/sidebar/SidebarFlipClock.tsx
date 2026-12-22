import { useGT } from "gt-react";
import { memo, useEffect, useState, type MouseEvent as ReactMouseEvent } from "react";

import { cn } from "../../lib/utils";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { SidebarMenuItem } from "../ui/sidebar";
import { formatFlipClockParts, msUntilNextSecond } from "./SidebarFlipClock.logic";

const SHOW_SECONDS_STORAGE_KEY = "t3code:sidebar-flip-clock-seconds";
const USE_24H_STORAGE_KEY = "t3code:sidebar-flip-clock-24h";
const DIGITS = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"] as const;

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

const RollingDigit = memo(function RollingDigit({
  char,
  muted = false,
}: {
  readonly char: string;
  readonly muted?: boolean;
}) {
  const digit = Number(char);
  const safeDigit = Number.isInteger(digit) && digit >= 0 && digit <= 9 ? digit : 0;

  return (
    <span
      aria-hidden="true"
      className={cn(
        "rolling-clock-window relative inline-flex h-4 w-[1ch] overflow-hidden leading-4",
        muted ? "text-muted-foreground/70" : "text-sidebar-foreground/85",
      )}
    >
      <span
        className="rolling-clock-reel flex flex-col items-center"
        style={{ transform: `translateY(-${safeDigit * 10}%)` }}
      >
        {DIGITS.map((value) => (
          <span key={value} className="flex h-4 items-center justify-center leading-4">
            {value}
          </span>
        ))}
      </span>
    </span>
  );
});

const MicroAnalogDial = memo(function MicroAnalogDial({
  hourDeg,
  minuteDeg,
  secondDeg,
  showSeconds,
}: {
  readonly hourDeg: number;
  readonly minuteDeg: number;
  readonly secondDeg: number;
  readonly showSeconds: boolean;
}) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 18 18"
      className="size-3.5 shrink-0 text-muted-foreground transition-colors group-hover:text-sidebar-foreground"
      fill="none"
    >
      <circle cx="9" cy="9" r="7.25" stroke="currentColor" strokeWidth="1.4" strokeOpacity="0.65" />
      <line
        x1="9"
        y1="9"
        x2="9"
        y2="5.2"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        transform={`rotate(${hourDeg.toFixed(1)} 9 9)`}
      />
      <line
        x1="9"
        y1="9"
        x2="9"
        y2="3.8"
        stroke="currentColor"
        strokeWidth="1.25"
        strokeLinecap="round"
        strokeOpacity="0.9"
        transform={`rotate(${minuteDeg.toFixed(1)} 9 9)`}
      />
      {showSeconds ? (
        <line
          x1="9"
          y1="9.8"
          x2="9"
          y2="3.5"
          stroke="var(--color-info)"
          strokeWidth="0.95"
          strokeLinecap="round"
          transform={`rotate(${secondDeg.toFixed(1)} 9 9)`}
        />
      ) : null}
      <circle cx="9" cy="9" r="1" fill="currentColor" />
    </svg>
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
    <SidebarMenuItem className="ml-auto shrink-0">
      <SharedTooltipTrigger
        render={
          <button
            type="button"
            data-sidebar-footer-clock
            aria-label={`${dateLabel} ${timeFullLabel}`}
            onClick={handleClick}
            onContextMenu={handleContextMenu}
            className="group inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-(--control-radius) px-2 font-mono text-xs font-medium tabular-nums transition-colors outline-hidden ring-ring hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset"
          />
        }
        label={tooltipLabel}
        side="top"
      >
        <MicroAnalogDial
          hourDeg={parts.hourDeg}
          minuteDeg={parts.minuteDeg}
          secondDeg={parts.secondDeg}
          showSeconds={showSeconds}
        />
        <span className="inline-flex items-center">
          <RollingDigit char={parts.hours[0] ?? "0"} />
          <RollingDigit char={parts.hours[1] ?? "0"} />
          <span
            aria-hidden="true"
            className={cn(
              "px-px text-muted-foreground transition-opacity duration-300",
              parts.colonLit ? "opacity-85" : "opacity-30",
            )}
          >
            :
          </span>
          <RollingDigit char={parts.minutes[0] ?? "0"} />
          <RollingDigit char={parts.minutes[1] ?? "0"} />
          {showSeconds ? (
            <>
              <span aria-hidden="true" className="px-px text-muted-foreground/55">
                :
              </span>
              <RollingDigit char={parts.seconds[0] ?? "0"} muted />
              <RollingDigit char={parts.seconds[1] ?? "0"} muted />
            </>
          ) : null}
          {parts.period ? (
            <span className="ml-1 text-3xs font-normal text-muted-foreground/75">
              {parts.period}
            </span>
          ) : null}
        </span>
      </SharedTooltipTrigger>
    </SidebarMenuItem>
  );
});

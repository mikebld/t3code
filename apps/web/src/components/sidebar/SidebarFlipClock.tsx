import { useGT } from "gt-react";
import { memo, useState, type MouseEvent as ReactMouseEvent } from "react";

import { useNowSecond } from "../../hooks/useNowSecond";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { SidebarMenuButton, SidebarMenuItem } from "../ui/sidebar";
import { formatFlipClockParts, rollingDigitTransform } from "./SidebarFlipClock.logic";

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

const RollingDigit = memo(function RollingDigit({ char }: { readonly char: string }) {
  return (
    <span className="rolling-clock-window">
      <span className="rolling-clock-reel" style={{ transform: rollingDigitTransform(char) }}>
        {DIGITS.map((value) => (
          <span key={value} className="rolling-clock-cell">
            {value}
          </span>
        ))}
      </span>
    </span>
  );
});

/** Lucide's clock geometry with live hands, so it matches the neighbouring footer icons. */
function ClockDialIcon({
  hourDeg,
  minuteDeg,
}: {
  readonly hourDeg: number;
  readonly minuteDeg: number;
}) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="lucide"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="12" cy="12" r="10" />
      <path d="M12 12V7.5" transform={`rotate(${hourDeg} 12 12)`} />
      <path d="M12 12V6" transform={`rotate(${minuteDeg} 12 12)`} />
    </svg>
  );
}

export const SidebarFlipClock = memo(function SidebarFlipClock() {
  const gt = useGT();
  const [showSeconds, setShowSeconds] = useState(() =>
    readStoredBoolean(SHOW_SECONDS_STORAGE_KEY, false),
  );
  const [use24Hour, setUse24Hour] = useState(() => readStoredBoolean(USE_24H_STORAGE_KEY, true));

  const date = new Date(useNowSecond());
  const parts = formatFlipClockParts(date, use24Hour);

  const dateLabel = new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(date);

  const timeLabel = `${parts.hours}:${parts.minutes}${parts.period ? ` ${parts.period}` : ""}`;
  const tooltipLabel = `${dateLabel} · ${
    showSeconds
      ? gt`Click to hide seconds, right-click for 12h/24h`
      : gt`Click to show seconds, right-click for 12h/24h`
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
    // Later items also set ml-auto, which would split the free space and strand the clock mid-row.
    <SidebarMenuItem className="ml-auto shrink-0 @max-[21rem]/sidebar-utility:hidden @min-[21rem]/sidebar-utility:[&~li]:ml-0">
      <SharedTooltipTrigger
        render={
          <SidebarMenuButton
            aria-label={`${dateLabel} ${timeLabel}`}
            onClick={handleClick}
            onContextMenu={handleContextMenu}
            size="sm"
          />
        }
        label={tooltipLabel}
        side="top"
      >
        <ClockDialIcon hourDeg={parts.hourDeg} minuteDeg={parts.minuteDeg} />
        <span aria-hidden="true" className="inline-flex items-center tabular-nums">
          <RollingDigit char={parts.hours[0] ?? "0"} />
          <RollingDigit char={parts.hours[1] ?? "0"} />
          <span>:</span>
          <RollingDigit char={parts.minutes[0] ?? "0"} />
          <RollingDigit char={parts.minutes[1] ?? "0"} />
          {showSeconds ? (
            <>
              <span>:</span>
              <RollingDigit char={parts.seconds[0] ?? "0"} />
              <RollingDigit char={parts.seconds[1] ?? "0"} />
            </>
          ) : null}
          {parts.period ? <span className="ml-1">{parts.period}</span> : null}
        </span>
      </SharedTooltipTrigger>
    </SidebarMenuItem>
  );
});

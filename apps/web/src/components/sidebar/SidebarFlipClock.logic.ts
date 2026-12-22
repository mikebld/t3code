export interface FlipClockParts {
  readonly hours: string;
  readonly minutes: string;
  readonly seconds: string;
  readonly period: "AM" | "PM" | null;
  readonly colonLit: boolean;
  readonly hourDeg: number;
  readonly minuteDeg: number;
  readonly secondDeg: number;
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

export function formatFlipClockParts(date: Date, use24Hour: boolean): FlipClockParts {
  const rawHours = date.getHours();
  const rawMinutes = date.getMinutes();
  const rawSeconds = date.getSeconds();
  const minutes = pad2(rawMinutes);
  const seconds = pad2(rawSeconds);
  const colonLit = rawSeconds % 2 === 0;
  const hourDeg = ((rawHours % 12) + rawMinutes / 60) * 30;
  const minuteDeg = (rawMinutes + rawSeconds / 60) * 6;
  const secondDeg = rawSeconds * 6;

  if (use24Hour) {
    return {
      hours: pad2(rawHours),
      minutes,
      seconds,
      period: null,
      colonLit,
      hourDeg,
      minuteDeg,
      secondDeg,
    };
  }

  const period: "AM" | "PM" = rawHours >= 12 ? "PM" : "AM";
  const twelveHour = rawHours % 12 === 0 ? 12 : rawHours % 12;
  return {
    hours: pad2(twelveHour),
    minutes,
    seconds,
    period,
    colonLit,
    hourDeg,
    minuteDeg,
    secondDeg,
  };
}

/** Milliseconds until the next whole-second boundary, clamped to avoid 0ms busy loops. */
export function msUntilNextSecond(nowMs: number): number {
  const remainder = nowMs % 1_000;
  return Math.max(20, 1_000 - remainder);
}

/** CSS transform that scrolls a 0-9 odometer reel to the requested digit slot. */
export function rollingDigitTransform(char: string): string {
  const digit = Number(char);
  const safeDigit = Number.isInteger(digit) && digit >= 0 && digit <= 9 ? digit : 0;
  return `translateY(calc(${safeDigit} * -1 * var(--rolling-clock-cell-height)))`;
}

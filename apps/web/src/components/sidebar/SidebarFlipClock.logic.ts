export interface FlipClockParts {
  readonly hours: string;
  readonly minutes: string;
  readonly seconds: string;
  readonly period: "AM" | "PM" | null;
  readonly colonLit: boolean;
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

export function formatFlipClockParts(date: Date, use24Hour: boolean): FlipClockParts {
  const rawHours = date.getHours();
  const minutes = pad2(date.getMinutes());
  const seconds = pad2(date.getSeconds());
  const colonLit = date.getSeconds() % 2 === 0;

  if (use24Hour) {
    return {
      hours: pad2(rawHours),
      minutes,
      seconds,
      period: null,
      colonLit,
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
  };
}

/** Milliseconds until the next whole-second boundary, clamped to avoid 0ms busy loops. */
export function msUntilNextSecond(nowMs: number): number {
  const remainder = nowMs % 1_000;
  return Math.max(20, 1_000 - remainder);
}

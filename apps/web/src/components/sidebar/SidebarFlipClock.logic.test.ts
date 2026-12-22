import { describe, expect, it } from "vite-plus/test";

import { formatFlipClockParts, rollingDigitTransform } from "./SidebarFlipClock.logic";

describe("SidebarFlipClock.logic", () => {
  it("formats 24-hour and 12-hour clock parts and analog hand angles cleanly", () => {
    const evening = new Date(2026, 11, 22, 22, 30, 15);
    expect(formatFlipClockParts(evening, true)).toEqual({
      hours: "22",
      minutes: "30",
      seconds: "15",
      period: null,
      hourDeg: 315,
      minuteDeg: 180,
    });
    expect(formatFlipClockParts(evening, false)).toEqual({
      hours: "10",
      minutes: "30",
      seconds: "15",
      period: "PM",
      hourDeg: 315,
      minuteDeg: 180,
    });

    const midnight = new Date(2026, 11, 22, 0, 0, 0);
    expect(formatFlipClockParts(midnight, false)).toMatchObject({
      hours: "12",
      minutes: "00",
      seconds: "00",
      period: "AM",
      hourDeg: 0,
      minuteDeg: 0,
    });
  });

  it("maps digits to cell-height reel offsets and clamps invalid input to 0", () => {
    expect(rollingDigitTransform("0")).toBe(
      "translateY(calc(0 * -1 * var(--rolling-clock-cell-height)))",
    );
    expect(rollingDigitTransform("5")).toBe(
      "translateY(calc(5 * -1 * var(--rolling-clock-cell-height)))",
    );
    expect(rollingDigitTransform("9")).toBe(
      "translateY(calc(9 * -1 * var(--rolling-clock-cell-height)))",
    );
    expect(rollingDigitTransform("x")).toBe(
      "translateY(calc(0 * -1 * var(--rolling-clock-cell-height)))",
    );
  });
});

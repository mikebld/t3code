import { describe, expect, it } from "vite-plus/test";

import { formatFlipClockParts, msUntilNextSecond } from "./SidebarFlipClock.logic";

describe("SidebarFlipClock.logic", () => {
  it("formats 24-hour and 12-hour clock parts cleanly", () => {
    const evening = new Date(2026, 11, 22, 22, 5, 8);
    expect(formatFlipClockParts(evening, true)).toEqual({
      hours: "22",
      minutes: "05",
      seconds: "08",
      period: null,
      colonLit: true,
    });
    expect(formatFlipClockParts(evening, false)).toEqual({
      hours: "10",
      minutes: "05",
      seconds: "08",
      period: "PM",
      colonLit: true,
    });

    const midnight = new Date(2026, 11, 22, 0, 0, 1);
    expect(formatFlipClockParts(midnight, false)).toEqual({
      hours: "12",
      minutes: "00",
      seconds: "01",
      period: "AM",
      colonLit: false,
    });
  });

  it("computes delay to the next whole second safely", () => {
    expect(msUntilNextSecond(10_250)).toBe(750);
    expect(msUntilNextSecond(10_000)).toBe(1_000);
    expect(msUntilNextSecond(10_995)).toBe(20);
  });
});

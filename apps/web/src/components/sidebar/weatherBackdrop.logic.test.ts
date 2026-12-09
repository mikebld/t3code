import { describe, expect, it } from "vite-plus/test";

import {
  fallbackWeatherConditionForHour,
  mapWmoCodeToWeatherCondition,
  mapWwoCodeToWeatherCondition,
} from "./weatherBackdrop.logic";

describe("weatherBackdrop.logic", () => {
  it("maps WMO weather codes and day/night flags accurately", () => {
    expect(mapWmoCodeToWeatherCondition(0, true)).toBe("clear-day");
    expect(mapWmoCodeToWeatherCondition(0, false)).toBe("clear-night");
    expect(mapWmoCodeToWeatherCondition(2, true)).toBe("partly-cloudy-day");
    expect(mapWmoCodeToWeatherCondition(2, false)).toBe("clear-night");
    expect(mapWmoCodeToWeatherCondition(3, true)).toBe("overcast");
    expect(mapWmoCodeToWeatherCondition(45, false)).toBe("fog");
    expect(mapWmoCodeToWeatherCondition(61, true)).toBe("rain");
    expect(mapWmoCodeToWeatherCondition(80, false)).toBe("rain");
    expect(mapWmoCodeToWeatherCondition(73, true)).toBe("snow");
    expect(mapWmoCodeToWeatherCondition(95, false)).toBe("thunderstorm");
  });

  it("picks a sensible day/night fallback by local hour", () => {
    expect(fallbackWeatherConditionForHour(12)).toBe("clear-day");
    expect(fallbackWeatherConditionForHour(23)).toBe("clear-night");
    expect(fallbackWeatherConditionForHour(5)).toBe("clear-night");
  });

  it("maps WorldWeatherOnline fallback codes accurately", () => {
    expect(mapWwoCodeToWeatherCondition(113, true)).toBe("clear-day");
    expect(mapWwoCodeToWeatherCondition(113, false)).toBe("clear-night");
    expect(mapWwoCodeToWeatherCondition(116, true)).toBe("partly-cloudy-day");
    expect(mapWwoCodeToWeatherCondition(122, true)).toBe("overcast");
    expect(mapWwoCodeToWeatherCondition(248, true)).toBe("fog");
    expect(mapWwoCodeToWeatherCondition(296, true)).toBe("rain");
    expect(mapWwoCodeToWeatherCondition(332, false)).toBe("snow");
    expect(mapWwoCodeToWeatherCondition(389, true)).toBe("thunderstorm");
  });
});

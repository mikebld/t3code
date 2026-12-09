import { msg } from "gt-react";

export const WEATHER_CONDITIONS = [
  "clear-day",
  "clear-night",
  "partly-cloudy-day",
  "overcast",
  "rain",
  "thunderstorm",
  "snow",
  "fog",
] as const;

export type WeatherCondition = (typeof WEATHER_CONDITIONS)[number];

export function isWeatherCondition(value: unknown): value is WeatherCondition {
  return typeof value === "string" && (WEATHER_CONDITIONS as readonly string[]).includes(value);
}

export const WEATHER_CONDITION_LABEL: Record<WeatherCondition, string> = {
  "clear-day": msg("Clear"),
  "clear-night": msg("Clear night"),
  "partly-cloudy-day": msg("Partly cloudy"),
  overcast: msg("Overcast"),
  rain: msg("Rain"),
  thunderstorm: msg("Thunderstorm"),
  snow: msg("Snow"),
  fog: msg("Fog"),
};

/**
 * Maps Open-Meteo WMO weather interpretation codes (0-99) and day/night flag
 * to one of the 8 bundled header artwork conditions.
 */
export function mapWmoCodeToWeatherCondition(code: number, isDay: boolean): WeatherCondition {
  if (code === 0) return isDay ? "clear-day" : "clear-night";
  if (code === 1 || code === 2) return isDay ? "partly-cloudy-day" : "clear-night";
  if (code === 3) return "overcast";
  if (code === 45 || code === 48) return "fog";
  if ((code >= 51 && code <= 67) || code === 80 || code === 81 || code === 82) {
    return "rain";
  }
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) {
    return "snow";
  }
  if (code === 95 || code === 96 || code === 99) {
    return "thunderstorm";
  }
  return isDay ? "partly-cloudy-day" : "clear-night";
}

export function fallbackWeatherConditionForHour(hour: number): WeatherCondition {
  return hour >= 7 && hour < 19 ? "clear-day" : "clear-night";
}

/**
 * Maps WorldWeatherOnline (wttr.in) weather codes and day/night flag to our 8 conditions.
 */
export function mapWwoCodeToWeatherCondition(code: number, isDay: boolean): WeatherCondition {
  if (code === 113) return isDay ? "clear-day" : "clear-night";
  if (code === 116) return isDay ? "partly-cloudy-day" : "clear-night";
  if (code === 119 || code === 122) return "overcast";
  if (code === 143 || code === 248 || code === 260) return "fog";
  if (code === 200 || code === 386 || code === 389 || code === 392 || code === 395) {
    return "thunderstorm";
  }
  if (
    code === 179 ||
    code === 182 ||
    code === 185 ||
    code === 227 ||
    code === 230 ||
    code === 323 ||
    code === 326 ||
    code === 329 ||
    code === 332 ||
    code === 335 ||
    code === 338 ||
    code === 368 ||
    code === 371 ||
    code === 374 ||
    code === 377
  ) {
    return "snow";
  }
  if (
    code === 176 ||
    (code >= 263 && code <= 320) ||
    code === 353 ||
    code === 356 ||
    code === 359 ||
    code === 362 ||
    code === 365
  ) {
    return "rain";
  }
  return isDay ? "partly-cloudy-day" : "clear-night";
}

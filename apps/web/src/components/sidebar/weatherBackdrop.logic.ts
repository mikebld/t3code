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

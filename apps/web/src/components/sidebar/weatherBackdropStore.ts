import * as Schema from "effect/Schema";
import { useEffect, useSyncExternalStore } from "react";

import { getLocalStorageItem, setLocalStorageItem } from "../../hooks/useLocalStorage";
import {
  fallbackWeatherConditionForHour,
  isWeatherCondition,
  mapWmoCodeToWeatherCondition,
  mapWwoCodeToWeatherCondition,
  type WeatherCondition,
} from "./weatherBackdrop.logic";

const WEATHER_CACHE_KEY = "t3code:weather-backdrop-cache:v2";
const WEATHER_GEO_CACHE_KEY = "t3code:weather-geo-cache:v2";
const WEATHER_OVERRIDE_KEY = "t3code:weather-backdrop-override:v1";

const WEATHER_TTL_MS = 15 * 60_000;
const WEATHER_REFRESH_INTERVAL_MS = 20 * 60_000;
const GEO_TTL_MS = 6 * 60 * 60_000;

const CachedGeoSchema = Schema.Struct({
  latitude: Schema.Finite,
  longitude: Schema.Finite,
  city: Schema.NullOr(Schema.String),
  fetchedAt: Schema.Finite,
});

const CachedWeatherSchema = Schema.Struct({
  condition: Schema.String,
  temperatureC: Schema.NullOr(Schema.Finite),
  city: Schema.NullOr(Schema.String),
  fetchedAt: Schema.Finite,
});

export interface WeatherBackdropState {
  readonly condition: WeatherCondition;
  readonly liveCondition: WeatherCondition;
  readonly temperatureC: number | null;
  readonly city: string | null;
  readonly override: WeatherCondition | null;
  readonly fetchedAt: number | null;
}

function readCachedWeather(): {
  condition: WeatherCondition;
  temperatureC: number | null;
  city: string | null;
  fetchedAt: number;
} | null {
  try {
    const stored = getLocalStorageItem(WEATHER_CACHE_KEY, CachedWeatherSchema);
    if (stored === null || !isWeatherCondition(stored.condition)) return null;
    return {
      condition: stored.condition,
      temperatureC: stored.temperatureC,
      city: stored.city,
      fetchedAt: stored.fetchedAt,
    };
  } catch {
    return null;
  }
}

function readWeatherOverride(): WeatherCondition | null {
  try {
    const stored = getLocalStorageItem(WEATHER_OVERRIDE_KEY, Schema.NullOr(Schema.String));
    return isWeatherCondition(stored) ? stored : null;
  } catch {
    return null;
  }
}

function readInitialState(): WeatherBackdropState {
  const cached = readCachedWeather();
  const override = readWeatherOverride();
  const liveCondition = cached?.condition ?? fallbackWeatherConditionForHour(new Date().getHours());
  return {
    condition: override ?? liveCondition,
    liveCondition,
    temperatureC: cached?.temperatureC ?? null,
    city: cached?.city ?? null,
    override,
    fetchedAt: cached?.fetchedAt ?? null,
  };
}

let state: WeatherBackdropState = readInitialState();
let inflight: Promise<void> | null = null;
const listeners = new Set<() => void>();

function emit(next: WeatherBackdropState) {
  state = next;
  for (const listener of listeners) listener();
}

export function setWeatherBackdropOverride(override: WeatherCondition | null) {
  try {
    setLocalStorageItem(WEATHER_OVERRIDE_KEY, override, Schema.NullOr(Schema.String));
  } catch {
    // Ignore storage failures.
  }
  emit({
    ...state,
    override,
    condition: override ?? state.liveCondition,
  });
}

async function fetchGeoFromIpWhoIs(): Promise<{
  readonly latitude: number;
  readonly longitude: number;
  readonly city: string | null;
} | null> {
  try {
    const response = await fetch("https://ipwho.is/", {
      signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) return null;
    const payload = (await response.json()) as {
      success?: boolean;
      latitude?: number;
      longitude?: number;
      city?: string;
    };
    if (payload.success === false) return null;
    const latitude = Number(payload.latitude);
    const longitude = Number(payload.longitude);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
    const city =
      typeof payload.city === "string" && payload.city.trim() ? payload.city.trim() : null;
    return { latitude, longitude, city };
  } catch {
    return null;
  }
}

async function fetchGeoFromGeoJs(): Promise<{
  readonly latitude: number;
  readonly longitude: number;
  readonly city: string | null;
} | null> {
  try {
    const response = await fetch("https://get.geojs.io/v1/ip/geo.json", {
      signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) return null;
    const payload = (await response.json()) as {
      latitude?: string | number;
      longitude?: string | number;
      city?: string;
    };
    const latitude = Number(payload.latitude);
    const longitude = Number(payload.longitude);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
    const city =
      typeof payload.city === "string" && payload.city.trim() ? payload.city.trim() : null;
    return { latitude, longitude, city };
  } catch {
    return null;
  }
}

async function resolveGeoLocation(): Promise<{
  readonly latitude: number;
  readonly longitude: number;
  readonly city: string | null;
} | null> {
  const now = Date.now();
  try {
    const cached = getLocalStorageItem(WEATHER_GEO_CACHE_KEY, CachedGeoSchema);
    if (cached !== null && now - cached.fetchedAt < GEO_TTL_MS) {
      return { latitude: cached.latitude, longitude: cached.longitude, city: cached.city };
    }
  } catch {
    // Ignore cache read failures.
  }

  const resolved = (await fetchGeoFromIpWhoIs()) ?? (await fetchGeoFromGeoJs());
  if (resolved === null) return null;
  try {
    setLocalStorageItem(
      WEATHER_GEO_CACHE_KEY,
      {
        latitude: resolved.latitude,
        longitude: resolved.longitude,
        city: resolved.city,
        fetchedAt: now,
      },
      CachedGeoSchema,
    );
  } catch {
    // Ignore cache write failures.
  }
  return resolved;
}

async function fetchWeatherFromOpenMeteo(): Promise<{
  readonly liveCondition: WeatherCondition;
  readonly temperatureC: number | null;
  readonly city: string | null;
} | null> {
  try {
    const geo = await resolveGeoLocation();
    if (geo === null) return null;
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(String(geo.latitude))}&longitude=${encodeURIComponent(String(geo.longitude))}&current=weather_code,is_day,temperature_2m&timezone=auto`;
    const response = await fetch(url, { signal: AbortSignal.timeout(8_000) });
    if (!response.ok) return null;
    const payload = (await response.json()) as {
      current?: {
        weather_code?: number;
        is_day?: number;
        temperature_2m?: number;
      };
    };
    const current = payload.current;
    if (!current || typeof current.weather_code !== "number") return null;
    const isDay = current.is_day === 1;
    const liveCondition = mapWmoCodeToWeatherCondition(current.weather_code, isDay);
    const temperatureC =
      typeof current.temperature_2m === "number" && Number.isFinite(current.temperature_2m)
        ? Math.round(current.temperature_2m)
        : null;
    return { liveCondition, temperatureC, city: geo.city };
  } catch {
    return null;
  }
}

async function fetchWeatherFromWttr(): Promise<{
  readonly liveCondition: WeatherCondition;
  readonly temperatureC: number | null;
  readonly city: string | null;
} | null> {
  try {
    const response = await fetch("https://wttr.in/?format=j1", {
      signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) return null;
    const payload = (await response.json()) as {
      current_condition?: ReadonlyArray<{
        temp_C?: string;
        weatherCode?: string;
      }>;
      nearest_area?: ReadonlyArray<{
        areaName?: ReadonlyArray<{ value?: string }>;
      }>;
    };
    const current = payload.current_condition?.[0];
    if (!current) return null;
    const code = Number(current.weatherCode);
    const parsedTemp = Number(current.temp_C);
    const temperatureC = Number.isFinite(parsedTemp) ? Math.round(parsedTemp) : null;
    const hour = new Date().getHours();
    const isDay = hour >= 7 && hour < 19;
    const liveCondition = Number.isFinite(code)
      ? mapWwoCodeToWeatherCondition(code, isDay)
      : fallbackWeatherConditionForHour(hour);
    const rawCity = payload.nearest_area?.[0]?.areaName?.[0]?.value;
    const city = typeof rawCity === "string" && rawCity.trim() ? rawCity.trim() : null;
    return { liveCondition, temperatureC, city };
  } catch {
    return null;
  }
}

export async function refreshWeatherBackdrop(force = false): Promise<void> {
  if (inflight !== null) return inflight;
  const now = Date.now();
  if (
    !force &&
    state.fetchedAt !== null &&
    state.temperatureC !== null &&
    now - state.fetchedAt < WEATHER_TTL_MS
  ) {
    return;
  }
  inflight = (async () => {
    try {
      const result = (await fetchWeatherFromOpenMeteo()) ?? (await fetchWeatherFromWttr());
      if (result === null) {
        console.warn("[weather-backdrop] Could not load live weather from Open-Meteo or wttr.in");
        return;
      }
      const fetchedAt = Date.now();
      try {
        setLocalStorageItem(
          WEATHER_CACHE_KEY,
          {
            condition: result.liveCondition,
            temperatureC: result.temperatureC,
            city: result.city,
            fetchedAt,
          },
          CachedWeatherSchema,
        );
      } catch {
        // Ignore cache write failures.
      }
      emit({
        ...state,
        liveCondition: result.liveCondition,
        condition: state.override ?? result.liveCondition,
        temperatureC: result.temperatureC,
        city: result.city,
        fetchedAt,
      });
    } catch (error) {
      console.warn("[weather-backdrop] Failed to refresh weather:", error);
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

export function useWeatherBackdrop(): WeatherBackdropState {
  const snapshot = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
    () => state,
  );

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- refreshes live weather on mount, visibility return, and 20-minute intervals
  useEffect(() => {
    void refreshWeatherBackdrop(false);
    const interval = globalThis.setInterval(() => {
      if (globalThis.document?.visibilityState === "visible") {
        void refreshWeatherBackdrop(false);
      }
    }, WEATHER_REFRESH_INTERVAL_MS);
    const onVisibility = () => {
      if (globalThis.document?.visibilityState === "visible") {
        void refreshWeatherBackdrop(false);
      }
    };
    globalThis.document?.addEventListener("visibilitychange", onVisibility);
    return () => {
      globalThis.clearInterval(interval);
      globalThis.document?.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  return snapshot;
}

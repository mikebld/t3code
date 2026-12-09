import { useGT, useMessages } from "gt-react";
import {
  CloudFogIcon,
  CloudIcon,
  CloudLightningIcon,
  CloudRainIcon,
  CloudSunIcon,
  MoonStarIcon,
  SnowflakeIcon,
  SunIcon,
  type LucideIcon,
} from "lucide-react";
import { memo, type MouseEvent as ReactMouseEvent } from "react";

import clearDayUrl from "../../assets/weather/clear-day.jpg";
import clearNightUrl from "../../assets/weather/clear-night.jpg";
import fogUrl from "../../assets/weather/fog.jpg";
import overcastUrl from "../../assets/weather/overcast.jpg";
import partlyCloudyDayUrl from "../../assets/weather/partly-cloudy-day.jpg";
import rainUrl from "../../assets/weather/rain.jpg";
import snowUrl from "../../assets/weather/snow.jpg";
import thunderstormUrl from "../../assets/weather/thunderstorm.jpg";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import {
  WEATHER_CONDITION_LABEL,
  WEATHER_CONDITIONS,
  type WeatherCondition,
} from "./weatherBackdrop.logic";
import { setWeatherBackdropOverride, useWeatherBackdrop } from "./weatherBackdropStore";

const WEATHER_ARTWORK_BY_CONDITION: Record<WeatherCondition, string> = {
  "clear-day": clearDayUrl,
  "clear-night": clearNightUrl,
  "partly-cloudy-day": partlyCloudyDayUrl,
  overcast: overcastUrl,
  rain: rainUrl,
  thunderstorm: thunderstormUrl,
  snow: snowUrl,
  fog: fogUrl,
};

const WEATHER_ICON_BY_CONDITION: Record<WeatherCondition, LucideIcon> = {
  "clear-day": SunIcon,
  "clear-night": MoonStarIcon,
  "partly-cloudy-day": CloudSunIcon,
  overcast: CloudIcon,
  rain: CloudRainIcon,
  thunderstorm: CloudLightningIcon,
  snow: SnowflakeIcon,
  fog: CloudFogIcon,
};

export function nextWeatherPreviewOverride(
  current: WeatherCondition | null,
): WeatherCondition | null {
  if (current === null) return WEATHER_CONDITIONS[0];
  const index = WEATHER_CONDITIONS.indexOf(current);
  if (index < 0 || index >= WEATHER_CONDITIONS.length - 1) return null;
  return WEATHER_CONDITIONS[index + 1] ?? null;
}

export const SidebarWeatherBackdrop = memo(function SidebarWeatherBackdrop() {
  const { condition } = useWeatherBackdrop();
  const src = WEATHER_ARTWORK_BY_CONDITION[condition];

  return (
    <div
      aria-hidden="true"
      data-sidebar-weather-backdrop={condition}
      className="sidebar-stage-backdrop pointer-events-none absolute inset-x-0 top-0 z-0 h-24 select-none overflow-hidden"
    >
      <img
        src={src}
        alt=""
        decoding="async"
        className="size-full object-cover object-center transition-opacity duration-500"
      />
      <div className="absolute inset-0 bg-gradient-to-b from-black/35 via-black/10 to-transparent" />
    </div>
  );
});

export const SidebarWeatherPill = memo(function SidebarWeatherPill() {
  const gt = useGT();
  const m = useMessages();
  const weather = useWeatherBackdrop();
  const Icon = WEATHER_ICON_BY_CONDITION[weather.condition];
  const conditionLabel = m(WEATHER_CONDITION_LABEL[weather.condition]);
  const tooltipSummary = [
    weather.temperatureC !== null ? `${weather.temperatureC}°C` : null,
    conditionLabel,
    weather.override !== null ? gt`Preview` : weather.city,
  ]
    .filter((part): part is string => part !== null)
    .join(" · ");

  const handleClick = (event: ReactMouseEvent<HTMLButtonElement>) => {
    if (event.altKey) {
      setWeatherBackdropOverride(null);
      return;
    }
    setWeatherBackdropOverride(nextWeatherPreviewOverride(weather.override));
  };

  return (
    <div className="flex h-7 min-w-0 items-center [-webkit-app-region:no-drag]">
      <SharedTooltipTrigger
        render={
          <button
            type="button"
            data-sidebar-weather-pill={weather.condition}
            aria-label={tooltipSummary}
            onClick={handleClick}
            onContextMenu={(event) => {
              event.preventDefault();
              setWeatherBackdropOverride(null);
            }}
            className="inline-flex h-5.5 max-w-full cursor-pointer items-center gap-1 rounded-full border border-white/15 bg-black/25 px-2 text-2xs font-medium text-white/85 backdrop-blur-xs transition-colors outline-hidden ring-ring hover:bg-black/35 hover:text-white focus-visible:ring-2 focus-visible:ring-inset"
          />
        }
        label={
          weather.override !== null
            ? `${tooltipSummary} · ${gt`Click for next, right-click for live`}`
            : `${tooltipSummary} · ${gt`Click to preview`}`
        }
        side="bottom"
      >
        <Icon className="size-3 shrink-0" />
        {weather.temperatureC !== null && weather.override === null ? (
          <span className="shrink-0 tabular-nums">{`${weather.temperatureC}°`}</span>
        ) : null}
        <span className="truncate">{conditionLabel}</span>
      </SharedTooltipTrigger>
    </div>
  );
});

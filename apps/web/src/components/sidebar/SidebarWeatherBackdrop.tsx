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
import { SidebarFlipClock } from "./SidebarFlipClock";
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
      className="sidebar-stage-backdrop pointer-events-none absolute inset-x-0 top-0 z-0 h-64 select-none overflow-hidden"
    >
      <img
        src={src}
        alt=""
        decoding="async"
        className="size-full object-cover object-top transition-opacity duration-500"
      />
      <div className="absolute inset-0 bg-gradient-to-b from-black/42 via-black/32 to-transparent" />
    </div>
  );
});

export const SidebarWeatherStatusRow = memo(function SidebarWeatherStatusRow() {
  const gt = useGT();
  const m = useMessages();
  const weather = useWeatherBackdrop();
  const Icon = WEATHER_ICON_BY_CONDITION[weather.condition];
  const conditionLabel = m(WEATHER_CONDITION_LABEL[weather.condition]);
  const tooltipSummary = [
    weather.temperatureC !== null ? `${weather.temperatureC}°C` : null,
    conditionLabel,
    weather.city,
    weather.override !== null ? gt`Preview` : null,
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
    <div className="relative z-10 flex min-w-0 items-center justify-between gap-2 px-3 pt-0.5 pb-2">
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
            className="group -mx-1.5 inline-flex min-w-0 max-w-full cursor-pointer items-center gap-2.5 rounded-lg px-1.5 py-1 text-left transition-colors outline-hidden ring-ring [-webkit-app-region:no-drag] hover:bg-white/8 focus-visible:ring-2 focus-visible:ring-inset"
          />
        }
        label={
          weather.override !== null
            ? `${tooltipSummary} · ${gt`Click for next, right-click for live`}`
            : `${tooltipSummary} · ${gt`Click to preview conditions`}`
        }
        side="bottom"
        align="start"
      >
        {weather.temperatureC !== null ? (
          <span className="shrink-0 text-2xl leading-none font-light tracking-tight text-white/95 tabular-nums drop-shadow-xs">
            {`${weather.temperatureC}°`}
          </span>
        ) : (
          <Icon className="size-5 shrink-0 text-white/85 drop-shadow-xs" />
        )}
        <span className="flex min-w-0 flex-col justify-center gap-0.5">
          <span className="flex items-center gap-1.5 text-xs leading-none font-medium text-white/90 drop-shadow-xs">
            {weather.temperatureC !== null ? (
              <Icon className="size-3 shrink-0 text-white/80" />
            ) : null}
            <span className="truncate">{conditionLabel}</span>
            {weather.override !== null ? (
              <span className="shrink-0 rounded-sm bg-white/15 px-1 py-0.5 text-3xs leading-none text-white/85">
                {gt`Preview`}
              </span>
            ) : null}
          </span>
          {weather.city ? (
            <span className="truncate text-2xs leading-tight text-white/60 drop-shadow-xs">
              {weather.city}
            </span>
          ) : null}
        </span>
      </SharedTooltipTrigger>
      <SidebarFlipClock />
    </div>
  );
});

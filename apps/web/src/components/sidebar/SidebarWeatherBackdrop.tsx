import { memo } from "react";

import clearDayUrl from "../../assets/weather/clear-day.jpg";
import clearNightUrl from "../../assets/weather/clear-night.jpg";
import fogUrl from "../../assets/weather/fog.jpg";
import overcastUrl from "../../assets/weather/overcast.jpg";
import partlyCloudyDayUrl from "../../assets/weather/partly-cloudy-day.jpg";
import rainUrl from "../../assets/weather/rain.jpg";
import snowUrl from "../../assets/weather/snow.jpg";
import thunderstormUrl from "../../assets/weather/thunderstorm.jpg";
import { WEATHER_CONDITIONS, type WeatherCondition } from "./weatherBackdrop.logic";
import { useWeatherBackdrop } from "./weatherBackdropStore";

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

export function nextWeatherPreviewOverride(
  current: WeatherCondition | null,
): WeatherCondition | null {
  if (current === null) return WEATHER_CONDITIONS[0];
  const index = WEATHER_CONDITIONS.indexOf(current);
  if (index < 0 || index >= WEATHER_CONDITIONS.length - 1) return null;
  return WEATHER_CONDITIONS[index + 1] ?? null;
}

import { NOTTINGHAM, TIMINGS, URLS, USER_AGENT } from '../config.js';

const WMO_MAP = new Map([
  [0, { label: 'Açık', icon: 'sun' }],
  [1, { label: 'Az Bulutlu', icon: 'partly-cloudy' }],
  [2, { label: 'Parçalı Bulutlu', icon: 'partly-cloudy' }],
  [3, { label: 'Kapalı', icon: 'cloud' }],
  [45, { label: 'Sisli', icon: 'fog' }],
  [48, { label: 'Kırağılı Sis', icon: 'fog' }],
  [51, { label: 'Hafif Çiseleme', icon: 'drizzle' }],
  [53, { label: 'Çiseleme', icon: 'drizzle' }],
  [55, { label: 'Yoğun Çiseleme', icon: 'drizzle' }],
  [56, { label: 'Hafif Dondurucu Çiseleme', icon: 'sleet' }],
  [57, { label: 'Dondurucu Çiseleme', icon: 'sleet' }],
  [61, { label: 'Hafif Yağmurlu', icon: 'rain' }],
  [63, { label: 'Yağmurlu', icon: 'rain' }],
  [65, { label: 'Şiddetli Yağmur', icon: 'heavy-rain' }],
  [66, { label: 'Hafif Dondurucu Yağmur', icon: 'sleet' }],
  [67, { label: 'Dondurucu Yağmur', icon: 'sleet' }],
  [71, { label: 'Hafif Karlı', icon: 'snow' }],
  [73, { label: 'Karlı', icon: 'snow' }],
  [75, { label: 'Yoğun Karlı', icon: 'snow' }],
  [77, { label: 'Kar Taneleri', icon: 'snow' }],
  [80, { label: 'Hafif Sağanak', icon: 'rain' }],
  [81, { label: 'Sağanak Yağış', icon: 'heavy-rain' }],
  [82, { label: 'Kuvvetli Sağanak', icon: 'heavy-rain' }],
  [85, { label: 'Hafif Kar Sağanağı', icon: 'snow' }],
  [86, { label: 'Yoğun Kar Sağanağı', icon: 'snow' }],
  [95, { label: 'Gök Gürültülü Fırtına', icon: 'storm' }],
  [96, { label: 'Dolulu Fırtına', icon: 'storm' }],
  [99, { label: 'Kuvvetli Dolulu Fırtına', icon: 'storm' }],
]);

export function wmoCodeToTurkish(code) {
  if (typeof code !== 'number' || !Number.isFinite(code)) {
    return { label: 'Bilinmiyor', icon: 'cloud' };
  }
  return WMO_MAP.get(code) || { label: `Hava Kodu ${code}`, icon: 'cloud' };
}

export function europeanAqiToTurkish(eaqi) {
  if (typeof eaqi !== 'number' || !Number.isFinite(eaqi)) {
    return { level: null, label: 'Veri yok', tone: 'muted' };
  }
  if (eaqi <= 20) return { level: 1, label: 'İyi', tone: 'good' };
  if (eaqi <= 40) return { level: 2, label: 'Uygun', tone: 'fair' };
  if (eaqi <= 60) return { level: 3, label: 'Orta', tone: 'moderate' };
  if (eaqi <= 80) return { level: 4, label: 'Kötü', tone: 'poor' };
  if (eaqi <= 100) return { level: 5, label: 'Çok Kötü', tone: 'very-poor' };
  return { level: 6, label: 'Aşırı Kötü', tone: 'extreme' };
}

export function extractHourlyPrecipitationProb(hourly, currentTimeIso) {
  if (!hourly || !Array.isArray(hourly.time) || hourly.time.length === 0) {
    return { probability: null, hourlyPrecipitationMm: null, hour: null };
  }

  const targetHourPrefix =
    typeof currentTimeIso === 'string' && currentTimeIso.length >= 13
      ? currentTimeIso.slice(0, 13)
      : null;

  let index = -1;
  if (targetHourPrefix) {
    index = hourly.time.findIndex((t) => typeof t === 'string' && t.slice(0, 13) === targetHourPrefix);
  }
  if (index === -1) return { probability: null, hourlyPrecipitationMm: null, hour: null };

  const rawProb = Array.isArray(hourly.precipitation_probability)
    ? hourly.precipitation_probability[index]
    : null;
  const rawPrecip = Array.isArray(hourly.precipitation) ? hourly.precipitation[index] : null;

  return {
    probability: typeof rawProb === 'number' && Number.isFinite(rawProb) ? rawProb : null,
    hourlyPrecipitationMm:
      typeof rawPrecip === 'number' && Number.isFinite(rawPrecip) ? rawPrecip : null,
    hour: hourly.time[index],
  };
}

function finiteOrNull(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function extractHourlyForecast(hourly, currentTimeIso, limit = 12) {
  if (!hourly || !Array.isArray(hourly.time) || hourly.time.length === 0) {
    return [];
  }
  const targetHourPrefix =
    typeof currentTimeIso === 'string' && currentTimeIso.length >= 13
      ? `${currentTimeIso.slice(0, 13)}:00`
      : null;

  let startIndex = 0;
  if (targetHourPrefix) {
    const exact = hourly.time.findIndex(
      (t) => typeof t === 'string' && t.slice(0, 13) === targetHourPrefix.slice(0, 13)
    );
    if (exact !== -1) {
      startIndex = exact;
    } else {
      const firstAfter = hourly.time.findIndex(
        (t) => typeof t === 'string' && t.slice(0, 16) >= targetHourPrefix
      );
      startIndex = firstAfter !== -1 ? firstAfter : 0;
    }
  }

  const maxCount = Math.max(0, Math.min(limit, hourly.time.length - startIndex));
  const out = [];
  for (let i = 0; i < maxCount; i += 1) {
    const idx = startIndex + i;
    const time = hourly.time[idx];
    if (typeof time !== 'string' || !time) continue;
    const weatherCode = Array.isArray(hourly.weather_code)
      ? finiteOrNull(hourly.weather_code[idx])
      : null;
    out.push({
      time,
      temperatureC: Array.isArray(hourly.temperature_2m)
        ? finiteOrNull(hourly.temperature_2m[idx])
        : null,
      precipitationMm: Array.isArray(hourly.precipitation)
        ? finiteOrNull(hourly.precipitation[idx])
        : null,
      precipitationProbabilityPercent: Array.isArray(hourly.precipitation_probability)
        ? finiteOrNull(hourly.precipitation_probability[idx])
        : null,
      weatherCode,
      conditionIcon: weatherCode !== null ? wmoCodeToTurkish(weatherCode).icon : null,
      windSpeedKmh: Array.isArray(hourly.wind_speed_10m)
        ? finiteOrNull(hourly.wind_speed_10m[idx])
        : null,
    });
  }
  return out;
}

export function parseForecastPayload(forecastJson) {
  const current = forecastJson?.current;
  if (!current || typeof current !== 'object') {
    throw new Error('Open-Meteo hava durumu yanıtında "current" alanı eksik');
  }
  const weatherCode = finiteOrNull(current.weather_code);
  const condition = wmoCodeToTurkish(weatherCode);
  const hourlyPrecip = extractHourlyPrecipitationProb(forecastJson.hourly, current.time);
  const daily = forecastJson?.daily && typeof forecastJson.daily === 'object' ? forecastJson.daily : null;
  const sunriseToday = Array.isArray(daily?.sunrise) && typeof daily.sunrise[0] === 'string' ? daily.sunrise[0] : null;
  const sunsetToday = Array.isArray(daily?.sunset) && typeof daily.sunset[0] === 'string' ? daily.sunset[0] : null;
  const tempMaxToday = Array.isArray(daily?.temperature_2m_max) ? finiteOrNull(daily.temperature_2m_max[0]) : null;
  const tempMinToday = Array.isArray(daily?.temperature_2m_min) ? finiteOrNull(daily.temperature_2m_min[0]) : null;
  const tomorrow = daily && Array.isArray(daily.time) && daily.time.length >= 2
    ? {
        date: daily.time[1],
        tempMaxC: Array.isArray(daily.temperature_2m_max) ? finiteOrNull(daily.temperature_2m_max[1]) : null,
        tempMinC: Array.isArray(daily.temperature_2m_min) ? finiteOrNull(daily.temperature_2m_min[1]) : null,
        precipProbMax: Array.isArray(daily.precipitation_probability_max) ? finiteOrNull(daily.precipitation_probability_max[1]) : null,
        weatherCode: Array.isArray(daily.weather_code) ? finiteOrNull(daily.weather_code[1]) : null,
        conditionIcon: Array.isArray(daily.weather_code) && finiteOrNull(daily.weather_code[1]) !== null
          ? wmoCodeToTurkish(daily.weather_code[1]).icon
          : null,
      }
    : null;

  return {
    observedAt: typeof current.time === 'string' ? current.time : null,
    timezone: typeof forecastJson.timezone === 'string' ? forecastJson.timezone : NOTTINGHAM.timezone,
    temperatureC: finiteOrNull(current.temperature_2m),
    apparentTemperatureC: finiteOrNull(current.apparent_temperature),
    humidityPercent: finiteOrNull(current.relative_humidity_2m),
    windSpeedKmh: finiteOrNull(current.wind_speed_10m),
    precipitationMm: finiteOrNull(current.precipitation),
    rainMm: finiteOrNull(current.rain),
    showersMm: finiteOrNull(current.showers),
    snowfallCm: finiteOrNull(current.snowfall),
    precipitationProbabilityPercent: hourlyPrecip.probability,
    hourlyPrecipitationMm: hourlyPrecip.hourlyPrecipitationMm,
    precipitationHour: hourlyPrecip.hour,
    weatherCode,
    conditionLabel: condition.label,
    conditionIcon: condition.icon,
    isDay: current.is_day === 1 ? true : current.is_day === 0 ? false : null,
    sunrise: sunriseToday,
    sunset: sunsetToday,
    tempMaxC: tempMaxToday,
    tempMinC: tempMinToday,
    tomorrow,
    hourlyForecast: extractHourlyForecast(forecastJson.hourly, current.time, 12),
  };
}

export function parseAirQualityPayload(aqiJson) {
  const current = aqiJson?.current;
  if (!current || typeof current !== 'object') {
    throw new Error('Open-Meteo hava kalitesi yanıtında "current" alanı eksik');
  }
  const europeanAqi = finiteOrNull(current.european_aqi);
  const pm25 = finiteOrNull(current.pm2_5);
  const rating = europeanAqiToTurkish(europeanAqi);

  return {
    observedAt: typeof current.time === 'string' ? current.time : null,
    europeanAqi,
    europeanAqiLabel: rating.label,
    europeanAqiTone: rating.tone,
    pm25,
    units: {
      europeanAqi: aqiJson?.current_units?.european_aqi || 'EAQI',
      pm25: aqiJson?.current_units?.pm2_5 || 'µg/m³',
    },
  };
}

export function parseWeatherPayloads(forecastJson, aqiJson, fetchedAtIso = new Date().toISOString()) {
  const weather = forecastJson ? parseForecastPayload(forecastJson) : null;
  const airQuality = aqiJson ? parseAirQualityPayload(aqiJson) : null;
  return {
    location: NOTTINGHAM.name,
    timezone: weather?.timezone || NOTTINGHAM.timezone,
    source: 'Open-Meteo',
    fetchedAt: fetchedAtIso,
    weather,
    airQuality,
  };
}

async function fetchJson(url, fetchImpl, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/json',
      },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

export function createWeatherService(options = {}) {
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const nowFn = options.nowFn || (() => Date.now());
  const refreshMs = options.refreshMs ?? TIMINGS.weatherRefreshMs;
  const timeoutMs = options.timeoutMs ?? TIMINGS.fetchTimeoutMs;
  const customForecastUrl = options.forecastUrl || null;
  const customAqiUrl = options.aqiUrl || null;

  const locationCaches = new Map();

  function normalizeCoords(loc = {}) {
    const lat = Number(loc.lat);
    const lon = Number(loc.lon);
    const hasCustom = Number.isFinite(lat) && Number.isFinite(lon) && lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180;
    if (!hasCustom) {
      return {
        key: 'default',
        lat: NOTTINGHAM.latitude,
        lon: NOTTINGHAM.longitude,
        name: NOTTINGHAM.name,
        timezone: NOTTINGHAM.timezone,
        isDefault: true,
      };
    }
    const rLat = Number(lat.toFixed(3));
    const rLon = Number(lon.toFixed(3));
    return {
      key: `${rLat},${rLon}`,
      lat: rLat,
      lon: rLon,
      name: typeof loc.name === 'string' && loc.name.trim() ? loc.name.trim().slice(0, 64) : `${rLat}, ${rLon}`,
      timezone: typeof loc.timezone === 'string' && loc.timezone.trim() ? loc.timezone.trim().slice(0, 64) : 'auto',
      isDefault: false,
    };
  }

  function buildUrls(coords) {
    if (coords.isDefault && customForecastUrl && customAqiUrl) {
      return { fUrl: customForecastUrl, aUrl: customAqiUrl };
    }
    const tzParam = encodeURIComponent(coords.timezone || 'auto');
    const fUrl =
      `https://api.open-meteo.com/v1/forecast?latitude=${coords.lat}&longitude=${coords.lon}` +
      `&current=temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,rain,showers,snowfall,weather_code,wind_speed_10m,is_day` +
      `&hourly=temperature_2m,precipitation_probability,precipitation,weather_code,wind_speed_10m` +
      `&daily=sunrise,sunset,temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code` +
      `&forecast_days=2&timezone=${tzParam}`;
    const aUrl =
      `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${coords.lat}&longitude=${coords.lon}` +
      `&current=european_aqi,pm2_5&timezone=${tzParam}`;
    return { fUrl: coords.isDefault && customForecastUrl ? customForecastUrl : fUrl, aUrl: coords.isDefault && customAqiUrl ? customAqiUrl : aUrl };
  }

  function getEntry(coords) {
    let entry = locationCaches.get(coords.key);
    if (!entry) {
      if (locationCaches.size >= 16) {
        const first = locationCaches.keys().next().value;
        if (first !== 'default') locationCaches.delete(first);
      }
      entry = {
        lastWeather: null,
        lastAqi: null,
        lastSuccessFetchedAt: null,
        lastAttemptMs: 0,
        lastAttemptAt: null,
        lastError: null,
        inFlight: null,
        name: coords.name,
      };
      locationCaches.set(coords.key, entry);
    } else {
      entry.name = coords.name;
    }
    return entry;
  }

  function buildResponse(entry, coords, status, offline, errors) {
    const hasAnyData = entry.lastWeather !== null || entry.lastAqi !== null;
    return {
      status,
      offline,
      location: entry.name || coords.name || NOTTINGHAM.name,
      latitude: coords.lat,
      longitude: coords.lon,
      timezone: entry.lastWeather?.timezone || (coords.timezone !== 'auto' ? coords.timezone : NOTTINGHAM.timezone),
      source: 'Open-Meteo',
      fetchedAt: entry.lastSuccessFetchedAt,
      lastAttemptAt: entry.lastAttemptAt,
      error: errors.length > 0 ? errors.join('; ') : null,
      data: hasAnyData ? { weather: entry.lastWeather, airQuality: entry.lastAqi } : null,
    };
  }

  async function refreshEntry(entry, coords) {
    const { fUrl, aUrl } = buildUrls(coords);

    const [weatherRes, aqiRes] = await Promise.allSettled([
      fetchJson(fUrl, fetchImpl, timeoutMs),
      fetchJson(aUrl, fetchImpl, timeoutMs),
    ]);

    const completedMs = nowFn();
    const completedIso = new Date(completedMs).toISOString();
    entry.lastAttemptMs = completedMs;
    entry.lastAttemptAt = completedIso;

    const errors = [];
    let weatherOk = false;
    let aqiOk = false;

    if (weatherRes.status === 'fulfilled') {
      try {
        entry.lastWeather = parseForecastPayload(weatherRes.value);
        weatherOk = true;
      } catch (err) {
        errors.push(`Hava durumu ayrıştırılamadı: ${err.message}`);
      }
    } else {
      errors.push(`Hava durumu alınamadı: ${weatherRes.reason?.message || 'bağlantı hatası'}`);
    }

    if (aqiRes.status === 'fulfilled') {
      try {
        entry.lastAqi = parseAirQualityPayload(aqiRes.value);
        aqiOk = true;
      } catch (err) {
        errors.push(`Hava kalitesi ayrıştırılamadı: ${err.message}`);
      }
    } else {
      errors.push(`Hava kalitesi alınamadı: ${aqiRes.reason?.message || 'bağlantı hatası'}`);
    }

    if (weatherOk || aqiOk) entry.lastSuccessFetchedAt = completedIso;
    entry.lastError = errors;

    if (weatherOk && aqiOk) return buildResponse(entry, coords, 'ok', false, []);
    if (weatherOk || aqiOk) return buildResponse(entry, coords, 'partial', false, errors);
    if (entry.lastWeather !== null || entry.lastAqi !== null) return buildResponse(entry, coords, 'stale', true, errors);
    return buildResponse(entry, coords, 'offline', true, errors);
  }

  async function getWeather(opts = {}) {
    const force = Boolean(opts.force);
    const coords = normalizeCoords(opts);
    const entry = getEntry(coords);
    if (!force && entry.inFlight) {
      return entry.inFlight;
    }
    const hasAnyData = entry.lastWeather !== null || entry.lastAqi !== null;
    const effectiveTtl = hasAnyData ? refreshMs : Math.min(refreshMs, 15_000);
    const age = nowFn() - entry.lastAttemptMs;
    if (!force && !entry.inFlight && entry.lastAttemptMs > 0 && age < effectiveTtl) {
      if (entry.lastError && entry.lastError.length > 0) {
        if (!hasAnyData) {
          return buildResponse(entry, coords, 'offline', true, entry.lastError);
        }
        const status = entry.lastError.length >= 2 ? 'stale' : 'partial';
        return buildResponse(entry, coords, status, status === 'stale', entry.lastError);
      }
      return buildResponse(entry, coords, 'ok', false, []);
    }

    if (!entry.inFlight) {
      entry.inFlight = refreshEntry(entry, coords).finally(() => {
        entry.inFlight = null;
      });
    }
    return entry.inFlight;
  }

  return { getWeather };
}

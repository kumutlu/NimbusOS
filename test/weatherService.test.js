import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createWeatherService,
  europeanAqiToTurkish,
  extractHourlyForecast,
  extractHourlyPrecipitationProb,
  parseWeatherPayloads,
  wmoCodeToTurkish,
} from '../src/services/weatherService.js';

const SAMPLE_FORECAST = {
  timezone: 'Europe/London',
  current: {
    time: '2026-12-29T16:30',
    temperature_2m: 10.3,
    apparent_temperature: 7.0,
    relative_humidity_2m: 88,
    precipitation: 0.2,
    rain: 0.2,
    showers: 0.0,
    snowfall: 0.0,
    weather_code: 61,
    wind_speed_10m: 20.2,
    is_day: 0,
  },
  hourly: {
    time: ['2026-12-29T15:00', '2026-12-29T16:00', '2026-12-29T17:00'],
    precipitation_probability: [35, 72, 40],
    precipitation: [0.0, 0.4, 0.1],
  },
};

const SAMPLE_AQI = {
  timezone: 'Europe/London',
  current_units: { european_aqi: 'EAQI', pm2_5: 'μg/m³' },
  current: {
    time: '2026-12-29T16:00',
    european_aqi: 22,
    pm2_5: 2.1,
  },
};

test('wmoCodeToTurkish maps codes to Turkish labels and icons', () => {
  assert.deepEqual(wmoCodeToTurkish(0), { label: 'Açık', icon: 'sun' });
  assert.deepEqual(wmoCodeToTurkish(3), { label: 'Kapalı', icon: 'cloud' });
  assert.deepEqual(wmoCodeToTurkish(61), { label: 'Hafif Yağmurlu', icon: 'rain' });
  assert.deepEqual(wmoCodeToTurkish(95), { label: 'Gök Gürültülü Fırtına', icon: 'storm' });
  assert.equal(wmoCodeToTurkish(null).label, 'Bilinmiyor');
});

test('europeanAqiToTurkish matches EEA thresholds', () => {
  assert.equal(europeanAqiToTurkish(15).label, 'İyi');
  assert.equal(europeanAqiToTurkish(22).label, 'Uygun');
  assert.equal(europeanAqiToTurkish(50).label, 'Orta');
  assert.equal(europeanAqiToTurkish(75).label, 'Kötü');
  assert.equal(europeanAqiToTurkish(95).label, 'Çok Kötü');
  assert.equal(europeanAqiToTurkish(120).label, 'Aşırı Kötü');
  assert.equal(europeanAqiToTurkish(null).label, 'Veri yok');
});

test('extractHourlyPrecipitationProb picks current hour entry', () => {
  const result = extractHourlyPrecipitationProb(SAMPLE_FORECAST.hourly, '2026-12-29T16:30');
  assert.equal(result.probability, 72);
  assert.equal(result.hourlyPrecipitationMm, 0.4);
  assert.equal(result.hour, '2026-12-29T16:00');
});

test('parseWeatherPayloads extracts Open-Meteo metrics accurately', () => {
  const parsed = parseWeatherPayloads(SAMPLE_FORECAST, SAMPLE_AQI, '2026-12-29T16:40:00.000Z');
  assert.equal(parsed.location, 'Nottingham');
  assert.equal(parsed.source, 'Open-Meteo');
  assert.equal(parsed.weather.temperatureC, 10.3);
  assert.equal(parsed.weather.apparentTemperatureC, 7.0);
  assert.equal(parsed.weather.conditionLabel, 'Hafif Yağmurlu');
  assert.equal(parsed.weather.precipitationMm, 0.2);
  assert.equal(parsed.weather.precipitationProbabilityPercent, 72);
  assert.equal(parsed.weather.isDay, false);
  assert.equal(parsed.airQuality.europeanAqi, 22);
  assert.equal(parsed.airQuality.europeanAqiLabel, 'Uygun');
  assert.equal(parsed.airQuality.pm25, 2.1);
});

test('createWeatherService returns null data when initially offline and stale data after prior live snapshot', async () => {
  let online = false;
  let clock = Date.parse('2026-12-29T16:40:00Z');

  const service = createWeatherService({
    refreshMs: 1000,
    nowFn: () => clock,
    fetchImpl: async (url) => {
      if (!online) throw new Error('offline');
      return {
        ok: true,
        json: async () => (url.includes('air-quality') ? SAMPLE_AQI : SAMPLE_FORECAST),
      };
    },
  });

  // İlk istek çevrimdışı — sahte veri yok
  const initialOffline = await service.getWeather({ force: true });
  assert.equal(initialOffline.status, 'offline');
  assert.equal(initialOffline.offline, true);
  assert.equal(initialOffline.data, null);
  assert.equal(initialOffline.fetchedAt, null);

  // Bağlantı gelir — canlı veri
  online = true;
  clock += 5000;
  const live = await service.getWeather({ force: true });
  assert.equal(live.status, 'ok');
  assert.equal(live.offline, false);
  assert.equal(live.data.weather.temperatureC, 10.3);
  assert.equal(live.data.airQuality.europeanAqi, 22);
  const liveFetchedAt = live.fetchedAt;

  // Bağlantı tekrar kopar — eski canlı veri 'stale' ve 'offline: true' ile korunur
  online = false;
  clock += 5000;
  const stale = await service.getWeather({ force: true });
  assert.equal(stale.status, 'stale');
  assert.equal(stale.offline, true);
  assert.equal(stale.fetchedAt, liveFetchedAt);
  assert.equal(stale.data.weather.temperatureC, 10.3);
  assert.equal(stale.data.airQuality.europeanAqi, 22);
});

test('extractHourlyForecast slices upcoming real hours and stays safe on partial or missing payloads', () => {
  const hourlyFull = {
    time: [
      '2026-12-29T15:00',
      '2026-12-29T16:00',
      '2026-12-29T17:00',
      '2026-12-29T18:00',
    ],
    temperature_2m: [9.5, 10.3, 9.8, 8.9],
    precipitation_probability: [20, 72, 45, 10],
    precipitation: [0.0, 0.4, 0.2, 0.0],
    weather_code: [3, 61, 51, 2],
    wind_speed_10m: [14.0, 20.2, 18.5, 12.1],
  };

  const full = extractHourlyForecast(hourlyFull, '2026-12-29T16:30', 2);
  assert.equal(full.length, 2);
  assert.deepEqual(full[0], {
    time: '2026-12-29T16:00',
    temperatureC: 10.3,
    precipitationMm: 0.4,
    precipitationProbabilityPercent: 72,
    weatherCode: 61,
    conditionIcon: 'rain',
    windSpeedKmh: 20.2,
  });
  assert.equal(full[1].time, '2026-12-29T17:00');
  assert.equal(full[1].conditionIcon, 'drizzle');

  // Partial fixture (no temperature/weather_code/wind arrays)
  const partial = extractHourlyForecast(SAMPLE_FORECAST.hourly, '2026-12-29T16:30', 12);
  assert.equal(partial.length, 2);
  assert.equal(partial[0].temperatureC, null);
  assert.equal(partial[0].conditionIcon, null);
  assert.equal(partial[0].precipitationProbabilityPercent, 72);

  // Missing / empty
  assert.deepEqual(extractHourlyForecast(null, '2026-12-29T16:30'), []);
  assert.deepEqual(extractHourlyForecast({ time: [] }, '2026-12-29T16:30'), []);
});

test('createWeatherService shares in-flight cold-start fetch across concurrent callers without returning null data', async () => {
  let fetchCount = 0;
  let clock = Date.parse('2027-01-02T11:11:48Z');

  const service = createWeatherService({
    refreshMs: 5 * 60 * 1000,
    nowFn: () => clock,
    fetchImpl: async (url) => {
      fetchCount += 1;
      await new Promise((r) => setTimeout(r, 40));
      return {
        ok: true,
        json: async () => (url.includes('air-quality') ? SAMPLE_AQI : SAMPLE_FORECAST),
      };
    },
  });

  const results = await Promise.all([
    service.getWeather(),
    service.getWeather(),
    service.getWeather(),
  ]);

  assert.equal(fetchCount, 2);
  for (const r of results) {
    assert.equal(r.status, 'ok');
    assert.equal(r.offline, false);
    assert.equal(r.data?.weather?.temperatureC, 10.3);
    assert.equal(r.data?.airQuality?.europeanAqi, 22);
  }
});

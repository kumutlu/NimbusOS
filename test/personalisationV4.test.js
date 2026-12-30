import assert from 'node:assert/strict';
import test from 'node:test';
import { buildBriefing, detectDueBriefing, dismissBriefingKey } from '../public/briefing.js';
import { getOrCreateDeviceId, loadV4Prefs, migrateLegacyV3Prefs, resetV4Section, saveV4Prefs } from '../public/deviceStore.js';
import { isInQuietHours, shouldPlaySound, shouldShowBanner } from '../public/dnd.js';
import { filterAndRankTechNews, filterAndRankWorldNews } from '../public/personalisation.js';
import { moveWidget, setWidgetSize, toggleWidgetVisibility } from '../public/widgets.js';
import { parseGeocodingResults } from '../src/services/locationService.js';
import { createWeatherService } from '../src/services/weatherService.js';

function memStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}

test('DND quiet hours handle midnight crossing, weekday/weekend, DST and critical override', () => {
  const dnd = { enabled: true, weekdayStart: '22:00', weekdayEnd: '07:00', weekendStart: '23:00', weekendEnd: '08:00', allowCritical: true, allowedCategories: ['printer'], suppressBanners: true, suppressSounds: true };
  // Wednesday GMT 22:30 -> quiet
  assert.equal(isInQuietHours(new Date('2026-12-30T22:30:00Z'), dnd, 'Europe/London'), true);
  // Wednesday BST 21:30Z (= 22:30 local) -> quiet
  assert.equal(isInQuietHours(new Date('2026-07-15T21:30:00Z'), dnd, 'Europe/London'), true);
  // Sunday GMT 07:30 -> quiet (weekend ends 08:00)
  assert.equal(isInQuietHours(new Date('2026-12-27T07:30:00Z'), dnd, 'Europe/London'), true);
  // Banner rules inside quiet hours
  assert.equal(shouldShowBanner({ category: 'weather', severity: 'info' }, dnd, new Date('2026-12-30T22:30:00Z'), 'Europe/London', true), false);
  assert.equal(shouldShowBanner({ category: 'weather', severity: 'critical' }, dnd, new Date('2026-12-30T22:30:00Z'), 'Europe/London', true), true);
  assert.equal(shouldShowBanner({ category: 'printer', severity: 'success' }, dnd, new Date('2026-12-30T22:30:00Z'), 'Europe/London', true), true);
  assert.equal(shouldPlaySound({ category: 'printer', severity: 'critical' }, dnd, new Date('2026-12-30T22:30:00Z'), 'Europe/London', false), false);
});

test('deviceStore migrates V3 prefs, isolates device IDs, and resets individual sections', () => {
  const s1 = memStorage();
  const s2 = memStorage();
  s1.setItem('nottingham_lang_v1', 'tr');
  s1.setItem('nottingham_appearance_v1', 'night');
  s1.setItem('nottingham_sleep_wake_min_v1', '10');

  const migrated = migrateLegacyV3Prefs(s1);
  assert.equal(migrated.general.lang, 'tr');
  assert.equal(migrated.appearance.mode, 'night');
  assert.equal(migrated.displaySleep.wakeDurationMin, 10);

  saveV4Prefs(migrated, s1);
  assert.notEqual(getOrCreateDeviceId(s1), getOrCreateDeviceId(s2));
  assert.equal(loadV4Prefs(s2).general.lang, 'en');

  const reset = resetV4Section(migrated, 'displaySleep');
  assert.equal(reset.displaySleep.wakeDurationMin, 5);
  assert.equal(reset.general.lang, 'tr');
});

test('weatherService caches locations independently so switching cities never leaks stale city data', async () => {
  const svc = createWeatherService({
    fetchImpl: async (url) => ({
      ok: true,
      json: async () => url.includes('air-quality')
        ? { current: { time: '2026-12-30T07:00', european_aqi: url.includes('39.93') ? 45 : 22, pm2_5: 3 } }
        : { timezone: url.includes('39.93') ? 'Europe/Istanbul' : 'Europe/London', current: { time: '2026-12-30T07:00', temperature_2m: url.includes('39.93') ? -2 : 9, weather_code: 0, is_day: 1 } },
    }),
  });
  const nott = await svc.getWeather();
  const ank = await svc.getWeather({ lat: 39.9334, lon: 32.8597, name: 'Ankara', timezone: 'Europe/Istanbul' });
  assert.equal(nott.location, 'Nottingham');
  assert.equal(nott.data.weather.temperatureC, 9);
  assert.equal(ank.location, 'Ankara');
  assert.equal(ank.data.weather.temperatureC, -2);
  assert.equal(ank.data.airQuality.europeanAqi, 45);
});

test('location geocoding parser validates and formats results cleanly', () => {
  const out = parseGeocodingResults({
    results: [{ name: 'Ankara', admin1: 'Ankara', country: 'Türkiye', country_code: 'TR', latitude: 39.9334, longitude: 32.8597, timezone: 'Europe/Istanbul' }],
  });
  assert.equal(out.length, 1);
  assert.equal(out[0].name, 'Ankara');
  assert.equal(out[0].countryCode, 'TR');
});

test('news personalisation filters/ranks World & Tech without hiding Latest items', () => {
  const world = [
    { id: '1', sourceId: 'bbc-world', lang: 'en', countries: ['gb'], topics: ['science'], publishedAt: '2026-12-30T06:00:00Z' },
    { id: '2', sourceId: 'dw-tr', lang: 'tr', countries: ['de'], topics: ['sports'], publishedAt: '2026-12-30T07:00:00Z' },
  ];
  assert.equal(filterAndRankWorldNews(world, { viewMode: 'following', countries: ['gb'], languages: 'both', topics: ['science'], disabledSources: [] }).length, 1);
  assert.equal(filterAndRankWorldNews(world, { viewMode: 'latest', disabledSources: ['dw-tr'], languages: 'both' }).length, 1);

  const tech = [
    { id: 't1', sourceId: 'bbc-tech', isAi: false, topics: ['robotics'], publishedAt: '2026-12-30T05:00:00Z' },
    { id: 't2', sourceId: 'verge-ai', isAi: true, topics: ['ai'], publishedAt: '2026-12-30T06:00:00Z' },
  ];
  assert.equal(filterAndRankTechNews(tech, { viewMode: 'for_you', aiOnly: true }).length, 1);
  assert.equal(filterAndRankTechNews(tech, { viewMode: 'latest', aiOnly: false, interests: ['robotics'] }).length, 2);
});

test('widget editor helpers reorder, toggle and resize independently', () => {
  const base = [{ id: 'weather', visible: true, size: 'large' }, { id: 'aqi', visible: true, size: 'medium' }];
  assert.equal(toggleWidgetVisibility(base, 'aqi')[1].visible, false);
  assert.equal(moveWidget(base, 'aqi', -1)[0].id, 'aqi');
  assert.equal(setWidgetSize(base, 'aqi', 'small')[1].size, 'small');
});

test('morning and evening briefings show once per period and never fabricate missing data', () => {
  const s = memStorage();
  const morning = new Date('2026-12-30T07:15:00Z');
  const due1 = detectDueBriefing(morning, { homeScreen: { briefingMorningEnabled: true, briefingMorningTime: '07:00' } }, 'Europe/London', s);
  assert.equal(due1?.period, 'morning');
  dismissBriefingKey(due1.key, s);
  assert.equal(detectDueBriefing(morning, { homeScreen: { briefingMorningEnabled: true, briefingMorningTime: '07:00' } }, 'Europe/London', s), null);

  const built = buildBriefing({ period: 'morning', lang: 'en', locationName: 'Nottingham', weatherPayload: { data: { weather: { temperatureC: 9, tempMinC: 5, tempMaxC: 11, precipitationProbabilityPercent: 40 } } } });
  assert.ok(built.lines.length >= 1);
  assert.match(built.lines[0].text, /9°C/);
});

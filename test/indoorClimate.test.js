import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildIndoorGraphSvg,
  convertTemp,
  formatIndoorHumidity,
  formatIndoorTemp,
  formatLiteraryEnvSummary,
  getIndoorDisplayLabel,
  listAvailableClimateSensors,
  resolveIndoorReading,
} from '../public/indoorClimate.js';
import { createDefaultV4Prefs, loadV4Prefs, saveV4Prefs } from '../public/deviceStore.js';
import { parseTuyaHumidityPayload } from '../src/services/adapters/tuyaHumidityAdapter.js';

const NOW = Date.parse('2026-12-30T13:25:00.000Z');

const SAMPLE_HOME = {
  devices: [
    {
      id: 'bambulab-humidity',
      name: 'Indoor Sensor',
      connected: true,
      adapterState: 'live',
      online: true,
      sensor: {
        temperatureC: 20.5,
        humidityPercent: 56,
        batteryPercent: null,
        batteryState: null,
        observedAt: '2026-12-30T13:21:26.000Z',
      },
      history24h: [
        { t: '2026-12-30T10:00:00.000Z', temperatureC: 18.2, humidityPercent: 62 },
        { t: '2026-12-30T11:30:00.000Z', temperatureC: 19.4, humidityPercent: 59 },
        { t: '2026-12-30T13:21:26.000Z', temperatureC: 20.5, humidityPercent: 56 },
      ],
      stats24h: { minTempC: 17.7, maxTempC: 20.5, minHumidity: 56, maxHumidity: 64, sampleCount: 24 },
    },
    {
      id: 'zigbee-climate',
      name: 'Zigbee Sıcaklık & Nem',
      connected: true,
      adapterState: 'live',
      sensors: [
        { id: 'living', name: 'Living Room', temperatureC: 21.3, humidityPercent: 48, batteryPercent: 88, observedAt: '2026-12-30T13:20:00.000Z' },
      ],
    },
  ],
};

test('tuyaHumidityAdapter backfills 24h min/max stats from real history points', () => {
  const parsed = parseTuyaHumidityPayload({
    deviceName: 'Indoor Sensor',
    paired: true,
    matched: true,
    online: true,
    status: 'live',
    sensor: { temperatureC: 20.5, humidityPercent: 56, observedAt: '2026-12-30T13:21:26.000Z' },
    history24h: [
      { t: '2026-12-30T08:00:00.000Z', temperatureC: 17.8, humidityPercent: 64 },
      { t: '2026-12-30T12:00:00.000Z', temperatureC: 20.1, humidityPercent: 58 },
    ],
  });
  assert.equal(parsed.stats24h.minTempC, 17.8);
  assert.equal(parsed.stats24h.maxTempC, 20.5);
  assert.equal(parsed.stats24h.minHumidity, 56);
  assert.equal(parsed.stats24h.maxHumidity, 64);
  assert.equal(parsed.stats24h.sampleCount, 2);
});

test('resolveIndoorReading reads live sensor, detects stale readings, and never fabricates missing data', () => {
  const live = resolveIndoorReading(SAMPLE_HOME, { sensorId: 'bambulab-humidity', nowMs: NOW });
  assert.equal(live.hasData, true);
  assert.equal(live.isStale, false);
  assert.equal(live.temperatureC, 20.5);
  assert.equal(live.humidityPercent, 56);

  const quietHeartbeat = resolveIndoorReading(SAMPLE_HOME, { sensorId: 'bambulab-humidity', nowMs: NOW + 60 * 60_000 });
  assert.equal(quietHeartbeat.isStale, false);

  const staleByAge = resolveIndoorReading(SAMPLE_HOME, { sensorId: 'bambulab-humidity', nowMs: NOW + 80 * 60_000 });
  assert.equal(staleByAge.isStale, true);

  const empty = resolveIndoorReading({ devices: [{ id: 'bambulab-humidity', adapterState: 'waiting_for_report', sensor: null }] }, { nowMs: NOW });
  assert.equal(empty.hasData, false);
  assert.equal(empty.isStale, false);
  assert.equal(formatIndoorTemp(empty.temperatureC, 'metric'), '—');
  assert.equal(formatIndoorHumidity(empty.humidityPercent, 'en'), '—');
});

test('sensor selector lists Indoor Sensor and future Zigbee room sensors', () => {
  const list = listAvailableClimateSensors(SAMPLE_HOME);
  assert.deepEqual(list.map((s) => s.id), ['bambulab-humidity', 'zigbee:living']);

  const z = resolveIndoorReading(SAMPLE_HOME, { sensorId: 'zigbee:living', nowMs: NOW });
  assert.equal(z.name, 'Living Room');
  assert.equal(z.temperatureC, 21.3);
  assert.equal(z.batteryPercent, 88);
});

test('unit conversion, EN/TR localisation, and Literary Clock strip format cleanly', () => {
  assert.equal(Math.round(convertTemp(20, 'imperial')), 68);
  assert.equal(formatIndoorTemp(20.5, 'metric', { decimals: 1, showUnit: true }), '20.5°C');
  assert.equal(formatIndoorTemp(20.0, 'imperial', { decimals: 1, showUnit: true }), '68.0°F');
  assert.equal(formatIndoorHumidity(56, 'en'), '56%');
  assert.equal(formatIndoorHumidity(56, 'tr'), '%56');
  assert.equal(getIndoorDisplayLabel('', 'en'), 'Indoor');
  assert.equal(getIndoorDisplayLabel('', 'tr'), 'İç ortam');
  assert.equal(getIndoorDisplayLabel('Study', 'tr'), 'Study');

  const reading = resolveIndoorReading(SAMPLE_HOME, { nowMs: NOW });
  assert.equal(
    formatLiteraryEnvSummary({ outdoorTempC: 6.2, indoorReading: reading, units: 'metric', lang: 'en' }),
    'Outdoor 6°  ·  Indoor 20.5°  ·  56% humidity'
  );
  assert.equal(
    formatLiteraryEnvSummary({ outdoorTempC: 6.2, indoorReading: reading, units: 'metric', lang: 'tr' }),
    'Dış ortam 6°  ·  İç ortam 20.5°  ·  %56 nem'
  );
  assert.equal(
    formatLiteraryEnvSummary({ outdoorTempC: 6.2, indoorReading: { hasData: false }, units: 'metric', lang: 'en' }),
    'Outdoor 6°'
  );
});

test('buildIndoorGraphSvg returns valid SVG for >=2 real points and null otherwise', () => {
  assert.equal(buildIndoorGraphSvg([{ t: '2026-12-30T10:00:00.000Z', temperatureC: 18.2 }]), null);
  const svg = buildIndoorGraphSvg(SAMPLE_HOME.devices[0].history24h, { key: 'temperatureC', stroke: '#f59e0b', fillId: 'g1' });
  assert.ok(svg && svg.startsWith('<svg') && svg.includes('<path d="M'));
  assert.ok(svg.includes('<circle'));
});

test('deviceStore persists indoor weather and Literary Clock env indicator prefs', () => {
  const defaults = createDefaultV4Prefs();
  assert.equal(defaults.weather.showIndoorTemp, true);
  assert.equal(defaults.weather.showIndoorHumidity, true);
  assert.equal(defaults.weather.indoorSensorId, 'bambulab-humidity');
  assert.equal(defaults.weather.indoorDisplayLabel, '');
  assert.equal(defaults.literaryClock.showEnvIndicator, true);

  const mem = new Map();
  const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  const p = loadV4Prefs(storage);
  p.weather.indoorDisplayLabel = 'Kitchen';
  p.weather.showIndoorHumidity = false;
  p.literaryClock.showEnvIndicator = false;
  saveV4Prefs(p, storage);
  const reloaded = loadV4Prefs(storage);
  assert.equal(reloaded.weather.indoorDisplayLabel, 'Kitchen');
  assert.equal(reloaded.weather.showIndoorHumidity, false);
  assert.equal(reloaded.literaryClock.showEnvIndicator, false);
});

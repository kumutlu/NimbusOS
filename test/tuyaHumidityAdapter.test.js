import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createTuyaHumidityAdapter,
  isLoopbackHttpUrl,
  parseTuyaHumidityPayload,
  sanitizeHumidityHistory,
} from '../src/services/adapters/tuyaHumidityAdapter.js';
import { createHomeLocalService } from '../src/services/homeLocalService.js';

test('isLoopbackHttpUrl accepts only loopback http URLs', () => {
  assert.equal(isLoopbackHttpUrl('http://127.0.0.1:8789/api/sensor'), 'http://127.0.0.1:8789/api/sensor');
  assert.equal(isLoopbackHttpUrl('http://localhost:8789/api/sensor'), 'http://localhost:8789/api/sensor');
  assert.equal(isLoopbackHttpUrl('https://127.0.0.1:8789/api/sensor'), null);
  assert.equal(isLoopbackHttpUrl('http://192.168.1.20:8789/api/sensor'), null);
  assert.equal(isLoopbackHttpUrl('http://100.64.0.10:8789/api/sensor'), null);
  assert.equal(isLoopbackHttpUrl('https://example.com/api/sensor'), null);
  assert.equal(isLoopbackHttpUrl(''), null);
});

test('tuyaHumidityAdapter reports ready_unconfigured when TUYA_HUMIDITY_URL is missing', async () => {
  const adapter = createTuyaHumidityAdapter({ env: {} });
  const res = await adapter.getStatus();
  assert.equal(res.id, 'bambulab-humidity');
  assert.equal(res.adapterState, 'ready_unconfigured');
  assert.equal(res.sensor, null);
  assert.deepEqual(res.history24h, []);
});

test('tuyaHumidityAdapter rejects non-loopback bridge URLs', async () => {
  const adapter = createTuyaHumidityAdapter({
    bridgeUrl: 'http://192.168.1.20:8789/api/sensor',
    fetchImpl: async () => {
      throw new Error('should not fetch');
    },
  });
  const res = await adapter.getStatus();
  assert.equal(res.adapterState, 'error');
  assert.equal(res.sensor, null);
});

test('parseTuyaHumidityPayload handles pairing_required without fake data or secrets', () => {
  const parsed = parseTuyaHumidityPayload({
    configured: true,
    paired: false,
    status: 'pairing_required',
    deviceName: 'Indoor Sensor',
    matched: false,
    online: null,
    sensor: null,
    history24h: [],
    stats24h: { minHumidity: null, maxHumidity: null, minTempC: null, maxTempC: null, sampleCount: 0 },
    access_token: 'SECRET_MUST_DROP',
    user_code: 'CODE_MUST_DROP',
  });
  assert.equal(parsed.adapterState, 'pairing_required');
  assert.equal(parsed.connected, false);
  assert.equal(parsed.sensor, null);
  assert.deepEqual(parsed.history24h, []);
  const raw = JSON.stringify(parsed);
  assert.ok(!raw.includes('SECRET_MUST_DROP'));
  assert.ok(!raw.includes('CODE_MUST_DROP'));
  assert.ok(!raw.includes('127.0.0.1'));
});

test('parseTuyaHumidityPayload handles live reading with and without battery', () => {
  const withBat = parseTuyaHumidityPayload({
    paired: true,
    status: 'live',
    deviceName: 'Indoor Sensor',
    matched: true,
    online: true,
    sensor: {
      temperatureC: 22.4,
      humidityPercent: 58,
      batteryPercent: 84,
      observedAt: '2026-12-29T22:00:00Z',
    },
    history24h: [
      { t: '2026-12-29T20:00:00Z', temperatureC: 22.0, humidityPercent: 50 },
      { t: '2026-12-29T22:00:00Z', temperatureC: 22.4, humidityPercent: 58 },
      { t: 'not-a-date', temperatureC: 22.0, humidityPercent: 50 },
      { t: '2026-12-29T21:00:00Z', temperatureC: 999, humidityPercent: 150 },
    ],
    stats24h: { minHumidity: 50, maxHumidity: 58, minTempC: 22.0, maxTempC: 22.4, sampleCount: 2 },
  });
  assert.equal(withBat.adapterState, 'live');
  assert.equal(withBat.connected, true);
  assert.equal(withBat.sensor.temperatureC, 22.4);
  assert.equal(withBat.sensor.humidityPercent, 58);
  assert.equal(withBat.sensor.batteryPercent, 84);
  assert.equal(withBat.history24h.length, 2);

  const noBat = parseTuyaHumidityPayload({
    paired: true,
    status: 'live',
    deviceName: 'Indoor Sensor',
    matched: true,
    online: true,
    sensor: { temperatureC: 21.1, humidityPercent: 49, batteryPercent: null, batteryState: 'high' },
    history24h: [],
  });
  assert.equal(noBat.sensor.batteryPercent, null);
  assert.equal(noBat.sensor.batteryState, 'high');
});

test('sanitizeHumidityHistory drops invalid points and caps length cleanly', () => {
  const many = Array.from({ length: 400 }, (_, i) => ({
    t: new Date(Date.UTC(2026, 11, 29, 0, i)).toISOString(),
    temperatureC: 20 + (i % 5),
    humidityPercent: 40 + (i % 20),
  }));
  const cleaned = sanitizeHumidityHistory([
    ...many,
    { t: 'bad', temperatureC: 20, humidityPercent: 50 },
    { t: '2026-12-29T10:00:00Z', temperatureC: NaN, humidityPercent: 200 },
  ]);
  assert.equal(cleaned.length, 288);
  assert.equal(cleaned.at(-1).t, many.at(-1).t);
});

test('parseTuyaHumidityPayload handles waiting_for_report honestly without fake data', () => {
  const parsed = parseTuyaHumidityPayload({
    configured: true,
    paired: true,
    status: 'waiting_for_report',
    deviceName: 'Indoor Sensor',
    matched: true,
    online: true,
    sensor: null,
    history24h: [],
    stats24h: { minHumidity: null, maxHumidity: null, minTempC: null, maxTempC: null, sampleCount: 0 },
  });
  assert.equal(parsed.adapterState, 'waiting_for_report');
  assert.equal(parsed.connected, false);
  assert.equal(parsed.sensor, null);
});

test('tuyaHumidityAdapter falls back to last real live reading as stale on fetch error', async () => {
  let fail = false;
  let now = 1_767_000_000_000;
  const adapter = createTuyaHumidityAdapter({
    bridgeUrl: 'http://127.0.0.1:8789/api/sensor',
    nowFn: () => now,
    cacheTtlMs: 1000,
    fetchImpl: async () => {
      if (fail) throw new Error('ECONNREFUSED');
      return new Response(
        JSON.stringify({
          paired: true,
          status: 'live',
          deviceName: 'Indoor Sensor',
          matched: true,
          online: true,
          sensor: { temperatureC: 21.5, humidityPercent: 52, observedAt: '2026-12-29T22:00:00Z' },
          history24h: [],
          stats24h: { sampleCount: 0 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    },
  });

  const live = await adapter.getStatus();
  assert.equal(live.adapterState, 'live');
  fail = true;
  now += 5000;
  const stale = await adapter.getStatus();
  assert.equal(stale.adapterState, 'stale');
  assert.equal(stale.sensor.humidityPercent, 52);
});

test('homeLocalService places bambulab-humidity right next to bambu-a1', async () => {
  const svc = createHomeLocalService({
    catAlertDir: '/nonexistent-dir-for-test',
    bambuAdapter: { getStatus: async () => ({ id: 'bambu-a1', name: 'Bambu Lab A1', adapterState: 'ready_unconfigured' }) },
    tuyaHumidityAdapter: {
      getStatus: async () => ({ id: 'bambulab-humidity', name: 'Indoor Sensor', adapterState: 'pairing_required' }),
    },
    zigbeeAdapter: { getStatus: async () => ({ id: 'zigbee-climate', name: 'Zigbee', adapterState: 'ready_unconfigured' }) },
  });
  const payload = await svc.getHomeDevices();
  assert.deepEqual(
    payload.devices.map((d) => d.id),
    ['bambu-a1', 'bambulab-humidity', 'garden-watch', 'zigbee-climate']
  );
  await svc.close();
});

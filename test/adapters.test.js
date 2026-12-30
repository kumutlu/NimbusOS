import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createBambuAdapter,
  decodeMqttPackets,
  encodeMqttConnect,
  encodeMqttPingreq,
  encodeMqttSubscribe,
  isPrivateHttpUrl,
  parseBambuReport,
} from '../src/services/adapters/bambuAdapter.js';
import {
  canServePersonalData,
  createFamilyAdapter,
  parseIcsEvents,
  parseQuekiTasks,
} from '../src/services/adapters/familyAdapter.js';
import {
  createPiholeAdapter,
  parsePiholeSummary,
} from '../src/services/adapters/piholeAdapter.js';
import {
  createZigbeeAdapter,
  parseZigbeeSensors,
} from '../src/services/adapters/zigbeeAdapter.js';

const NOW = Date.parse('2026-12-29T17:30:00Z');

test('isPrivateHttpUrl accepts private/loopback URLs and rejects public URLs', () => {
  assert.ok(isPrivateHttpUrl('http://127.0.0.1/api'));
  assert.ok(isPrivateHttpUrl('http://192.168.1.22:8080/status'));
  assert.ok(isPrivateHttpUrl('https://100.64.0.10:8443/stats'));
  assert.equal(isPrivateHttpUrl('https://example.com/status'), null);
  assert.equal(isPrivateHttpUrl('javascript:alert(1)'), null);
});

test('bambuAdapter parses telemetry, enforces read-only MQTT subscribe topic, and distinguishes unconfigured vs live', async () => {
  const report = parseBambuReport(
    {
      print: {
        mc_percent: 64,
        mc_remaining_time: 74,
        nozzle_temper: 215.4,
        nozzle_target_temper: 220,
        bed_temper: 59.8,
        bed_target_temper: 60,
        gcode_state: 'RUNNING',
        layer_num: 124,
        total_layer_num: 240,
        subtask_name: '<b>Bracket</b>.3mf',
      },
    },
    '2026-12-29T17:30:00.000Z'
  );
  assert.equal(report.progressPercent, 64);
  assert.equal(report.remainingMinutes, 74);
  assert.equal(report.nozzleTemp, 215.4);
  assert.equal(report.bedTemp, 59.8);
  assert.equal(report.stateLabel, 'Baskıda');
  assert.equal(report.layer, 124);
  assert.equal(report.jobName, 'Bracket .3mf');

  // Read-only MQTT packet checks (NO publish/command topic allowed)
  const conn = encodeMqttConnect({ clientId: 'test', username: 'bblp', password: 'pw' });
  assert.equal(conn[0], 0x10);
  const sub = encodeMqttSubscribe({ packetId: 1, topicFilter: 'device/01P00A000000/report' });
  assert.equal(sub[0], 0x82);
  assert.throws(() => encodeMqttSubscribe({ topicFilter: 'device/01P00A000000/request' }));
  assert.deepEqual(encodeMqttPingreq(), Buffer.from([0xc0, 0x00]));

  // Decode CONNACK + PUBLISH
  const topic = Buffer.from('device/01P00A000000/report', 'utf8');
  const body = Buffer.from('{"print":{"mc_percent":50}}', 'utf8');
  const topicLen = Buffer.allocUnsafe(2);
  topicLen.writeUInt16BE(topic.length, 0);
  const pubRemLen = 2 + topic.length + body.length;
  const pubPkt = Buffer.concat([Buffer.from([0x30, pubRemLen]), topicLen, topic, body]);
  const connAck = Buffer.from([0x20, 0x02, 0x00, 0x00]);
  const decoded = decodeMqttPackets(Buffer.concat([connAck, pubPkt]));
  assert.equal(decoded.packets.length, 2);
  assert.equal(decoded.packets[0].type, 'CONNACK');
  assert.equal(decoded.packets[1].type, 'PUBLISH');
  assert.equal(decoded.packets[1].payload, '{"print":{"mc_percent":50}}');

  // Unconfigured state
  const unconf = createBambuAdapter({ statusUrl: '', host: '', serial: '', accessCode: '' });
  const unconfStatus = await unconf.getStatus();
  assert.equal(unconfStatus.adapterState, 'ready_unconfigured');
  assert.equal(unconfStatus.connected, false);
  assert.equal(unconfStatus.readOnly, true);

  // HTTP bridge live state
  const live = createBambuAdapter({
    statusUrl: 'http://127.0.0.1:9999/bambu',
    nowFn: () => NOW,
    fetchImpl: async () => ({
      ok: true,
      json: async () => ({ mc_percent: 42, mc_remaining_time: 18, nozzle_temper: 210, bed_temper: 60, gcode_state: 'RUNNING' }),
    }),
  });
  const liveStatus = await live.getStatus();
  assert.equal(liveStatus.adapterState, 'live');
  assert.equal(liveStatus.telemetry.progressPercent, 42);
  live.close();
});

test('piholeAdapter fetches only aggregate counts, re-auths on 401, and never exposes domains/clients', async () => {
  const parsed = parsePiholeSummary({
    queries: { total: 42000, blocked: 12600, percent_blocked: 30.0 },
    status: 'enabled',
  });
  assert.deepEqual(Object.keys(parsed).sort(), ['blockedQueries', 'blockingEnabled', 'fetchedAt', 'percentBlocked', 'totalQueries']);
  assert.equal(parsed.totalQueries, 42000);
  assert.equal(parsed.blockedQueries, 12600);
  assert.equal(parsed.percentBlocked, 30);

  const calls = [];
  let authCount = 0;
  let summaryAttempt = 0;
  const adapter = createPiholeAdapter({
    apiUrl: 'http://127.0.0.1/api',
    appPassword: 'dummy-test-password',
    nowFn: () => NOW,
    fetchImpl: async (url, init) => {
      calls.push({ url, method: init?.method || 'GET' });
      if (url.endsWith('/auth') && init?.method === 'POST') {
        authCount++;
        return { ok: true, json: async () => ({ session: { sid: `sid-${authCount}` } }) };
      }
      if (url.endsWith('/stats/summary')) {
        summaryAttempt++;
        if (summaryAttempt === 1) return { ok: false, status: 401 };
        return {
          ok: true,
          status: 200,
          json: async () => ({ queries: { total: 1000, blocked: 250, percent_blocked: 25.0 }, status: 'enabled' }),
        };
      }
      return { ok: true, status: 200 };
    },
  });

  const res = await adapter.getAggregateSummary({ force: true });
  assert.equal(res.adapterState, 'live');
  assert.equal(res.summary.totalQueries, 1000);
  assert.equal(authCount, 2);
  // Asla top_domains veya top_clients uç noktalarını çağırmamalı
  assert.ok(calls.every((c) => !c.url.includes('domain') && !c.url.includes('client') && !c.url.includes('history')));
  await adapter.close();

  const unconf = createPiholeAdapter({ appPassword: '', summaryUrl: '' });
  assert.equal((await unconf.getAggregateSummary()).adapterState, 'ready_unconfigured');
});

test('zigbeeAdapter parses generic sensors and Home Assistant states', async () => {
  const generic = parseZigbeeSensors([
    { id: 'living', name: 'Salon', temperatureC: 21.4, humidityPercent: 48, batteryPercent: 85 },
  ]);
  assert.equal(generic.length, 1);
  assert.equal(generic[0].name, 'Salon');
  assert.equal(generic[0].temperatureC, 21.4);

  const hass = parseZigbeeSensors([
    { entity_id: 'sensor.salon_temperature', state: '22.3', attributes: { device_class: 'temperature', friendly_name: 'Salon Temperature' } },
    { entity_id: 'sensor.salon_humidity', state: '45', attributes: { device_class: 'humidity', friendly_name: 'Salon Humidity' } },
    { entity_id: 'switch.lamp', state: 'on', attributes: { friendly_name: 'Lamp' } },
  ]);
  assert.equal(hass.length, 1);
  assert.equal(hass[0].temperatureC, 22.3);
  assert.equal(hass[0].humidityPercent, 45);

  const unconf = createZigbeeAdapter({ sensorsUrl: '' });
  assert.equal((await unconf.getStatus()).adapterState, 'ready_unconfigured');
});

test('familyAdapter parses ICS/Queki and blocks personal data on unprotected LAN', async () => {
  const ics = [
    'BEGIN:VCALENDAR',
    'BEGIN:VEVENT',
    'SUMMARY:Aile Akşam Yemeği',
    'DTSTART:20261230T180000Z',
    'DTEND:20261230T200000Z',
    'LOCATION:Ev',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'SUMMARY:Çok Eski Olay',
    'DTSTART:20250101T100000Z',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
  const events = parseIcsEvents(ics, NOW);
  assert.equal(events.length, 1);
  assert.equal(events[0].title, 'Aile Akşam Yemeği');

  const tasks = parseQuekiTasks([{ id: '1', title: 'Süt al', completed: false }, { id: '2', title: 'Bitti', completed: true }]);
  assert.equal(tasks[0].title, 'Süt al');

  // Gizlilik kapısı: 192.168.1.21 düz HTTP LAN isteği kişisel veriyi ALMAMALI
  assert.equal(canServePersonalData({ isLoopback: false }, { familyViewToken: 'secret-key' }), false);
  assert.equal(
    canServePersonalData({ isLoopback: false, familyKeyHeader: 'secret-key' }, { familyViewToken: 'secret-key' }),
    true
  );

  const adapter = createFamilyAdapter({
    quekiUrl: 'http://127.0.0.1:9998/tasks',
    calendarUrl: 'http://127.0.0.1:9998/cal.ics',
    familyViewToken: 'secret-key',
    nowFn: () => NOW,
    fetchImpl: async (url) => {
      if (url.includes('tasks')) return { ok: true, json: async () => [{ id: '1', title: 'Gizli görev', completed: false }] };
      return { ok: true, headers: { get: () => 'text/calendar' }, text: async () => ics };
    },
  });

  const lanView = await adapter.getItems({ isLoopback: false }, { up: true, ms: 20 });
  assert.equal(lanView[0].adapterState, 'protected_lan');
  assert.deepEqual(lanView[0].tasks, []);
  assert.equal(lanView[1].adapterState, 'protected_lan');
  assert.deepEqual(lanView[1].events, []);

  const authView = await adapter.getItems({ isLoopback: false, familyKeyHeader: 'secret-key' }, { up: true, ms: 20 });
  assert.equal(authView[0].adapterState, 'live');
  assert.equal(authView[0].tasks[0].title, 'Gizli görev');
  assert.equal(authView[1].adapterState, 'live');
  assert.equal(authView[1].events[0].title, 'Aile Akşam Yemeği');
});

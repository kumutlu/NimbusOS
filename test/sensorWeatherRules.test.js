import assert from 'node:assert/strict';
import test from 'node:test';
import {
  evaluateFamilyTransition,
  evaluateHomeServerTransition,
  evaluateHumidityTransition,
  evaluateWeatherTransition,
} from '../src/services/notificationRules.js';

test('humidity rules enforce sustained min duration, hysteresis, recovery, and ignore waiting/stale data', () => {
  const rules = { enabled: true, highHumidityWarn: 60, highHumidityCrit: 70, lowHumidityWarn: 30, highTempWarn: 28, lowTempWarn: 12, batteryLowPercent: 20, minDurationMin: 5, hysteresisHumidity: 3, hysteresisTemp: 1, notifyRecovery: true, notifyOffline: true };
  let now = Date.parse('2026-12-30T08:00:00Z');

  // waiting_for_report -> zero alerts
  const waiting = evaluateHumidityTransition({}, { adapterState: 'waiting_for_report', sensor: null }, rules, now);
  assert.equal(waiting.notifications.length, 0);

  // Stale reading -> ignored
  const stale = evaluateHumidityTransition(waiting.nextState, {
    adapterState: 'stale',
    sensor: { humidityPercent: 85, temperatureC: 20, observedAt: new Date(now).toISOString() },
  }, rules, now);
  assert.equal(stale.notifications.length, 0);

  // First high humidity reading (starts 5-min timer, no alert yet)
  const first = evaluateHumidityTransition({}, {
    adapterState: 'live',
    sensor: { humidityPercent: 64, temperatureC: 20, observedAt: new Date(now).toISOString() },
  }, rules, now);
  assert.equal(first.notifications.length, 0);

  // After 4 min -> still no alert
  now += 4 * 60_000;
  const min4 = evaluateHumidityTransition(first.nextState, {
    adapterState: 'live',
    sensor: { humidityPercent: 64, temperatureC: 20, observedAt: new Date(now).toISOString() },
  }, rules, now);
  assert.equal(min4.notifications.length, 0);

  // After 5+ min -> fires high humidity warning once
  now += 65_000;
  const min5 = evaluateHumidityTransition(min4.nextState, {
    adapterState: 'live',
    sensor: { humidityPercent: 64, temperatureC: 20, observedAt: new Date(now).toISOString() },
  }, rules, now);
  assert.equal(min5.notifications.length, 1);
  assert.equal(min5.notifications[0].severity, 'warning');

  // Drop to 59% (within hysteresis 60 - 3 = 57) -> NO recovery yet
  now += 60_000;
  const hyst = evaluateHumidityTransition(min5.nextState, {
    adapterState: 'live',
    sensor: { humidityPercent: 59, temperatureC: 20, observedAt: new Date(now).toISOString() },
  }, rules, now);
  assert.equal(hyst.notifications.length, 0);

  // Drop to 56% (<= 57) -> recovery alert!
  now += 60_000;
  const rec = evaluateHumidityTransition(hyst.nextState, {
    adapterState: 'live',
    sensor: { humidityPercent: 56, temperatureC: 20, observedAt: new Date(now).toISOString() },
  }, rules, now);
  assert.equal(rec.notifications.length, 1);
  assert.match(rec.notifications[0].titleEn, /normal/i);
});

test('weather rules use accurate hourly wording and respect cooldowns & AQI bands', () => {
  const rules = { enabled: true, rainProbThreshold: 70, snowExpected: true, windKmhThreshold: 50, lowTempC: 2, highTempC: 28, frostRisk: true, aqiChange: true, cooldownMin: 180 };
  const now = Date.parse('2026-12-30T08:00:00Z');
  const payload = {
    status: 'ok',
    location: 'Nottingham',
    data: {
      weather: {
        temperatureC: 0,
        windSpeedKmh: 55,
        hourlyForecast: [{ time: '2026-12-30T09:00', precipitationProbabilityPercent: 85, weatherCode: 61 }],
      },
      airQuality: { europeanAqi: 20 },
    },
  };
  const r1 = evaluateWeatherTransition({}, payload, rules, now);
  assert.ok(r1.notifications.some((n) => /Hourly forecast/i.test(n.bodyEn) && !/15 minutes/i.test(n.bodyEn)));
  assert.ok(r1.notifications.some((n) => /Strong winds/i.test(n.titleEn)));
  assert.ok(r1.notifications.some((n) => /Frost risk/i.test(n.titleEn)));

  // Repeat immediately -> suppressed by cooldown
  const r2 = evaluateWeatherTransition(r1.nextState, payload, rules, now + 60_000);
  assert.equal(r2.notifications.length, 0);

  // AQI deteriorates to Moderate (band 3)
  const worse = { ...payload, data: { ...payload.data, airQuality: { europeanAqi: 52 } } };
  const r3 = evaluateWeatherTransition(r2.nextState, worse, rules, now + 120_000);
  assert.ok(r3.notifications.some((n) => /Air quality is now Moderate/i.test(n.titleEn)));
});

test('home server rules require sustained checks and distinguish hub vs pihole vs internet', () => {
  const rules = { enabled: true, cpuTempC: 80, diskPercent: 85, freeDiskGb: 10, notifyServiceDown: true, notifyPiholeDown: true, notifyInternetDown: true, notifyRecovery: true, sustainedChecks: 2, cooldownMin: 30 };
  const now = Date.parse('2026-12-30T08:00:00Z');
  const bad = {
    homeHubConnected: false,
    server: { temperatures: [{ celsius: 86 }], disks: [{ path: '/', percent: 90, available: 5 * 1024 ** 3 }] },
    pihole: { installed: true, running: false },
    internet: { online: false },
    services: [{ id: 'nextcloud', state: 'down' }],
  };
  const tick1 = evaluateHomeServerTransition({}, bad, rules, now);
  assert.equal(tick1.notifications.length, 0); // spike suppressed!

  const tick2 = evaluateHomeServerTransition(tick1.nextState, bad, rules, now + 60_000);
  assert.ok(tick2.notifications.some((n) => n.titleEn === 'Monitoring service unavailable'));
  assert.ok(tick2.notifications.some((n) => n.titleEn === 'Pi-hole DNS unavailable'));
  assert.ok(tick2.notifications.some((n) => n.titleEn === 'Internet connection issue'));
  assert.ok(tick2.notifications.some((n) => n.titleEn === 'Service unavailable: nextcloud'));
});

test('family rules emit strictly privacy-safe generic messages with zero PII leak', () => {
  const init = evaluateFamilyTransition({}, {
    items: [{ id: 'queki', adapterState: 'live', tasks: [{ title: 'Secret Child Chore', assignee: 'Alice', completed: false }] }],
  }, { enabled: true });
  assert.equal(init.notifications.length, 0);

  const upd = evaluateFamilyTransition(init.nextState, {
    items: [{ id: 'queki', adapterState: 'live', tasks: [{ title: 'Secret Child Chore', assignee: 'Alice', completed: true }] }],
  }, { enabled: true });
  assert.equal(upd.notifications.length, 1);
  assert.equal(upd.notifications[0].titleEn, 'Family tasks updated');
  assert.ok(!JSON.stringify(upd.notifications[0]).includes('Alice'));
  assert.ok(!JSON.stringify(upd.notifications[0]).includes('Secret Child Chore'));
});

import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isAllowedHostHeader,
  isPrivateRemoteAddress,
  resolveHosts,
} from '../src/config.js';
import {
  createDiscoverService,
  parseWikiOnThisDay,
  selectDailyInvention,
} from '../src/services/discoverService.js';
import {
  createHomeLocalService,
  parseHomeHubMetrics,
  parsePiholeStatusText,
} from '../src/services/homeLocalService.js';
import {
  createLiveWorldService,
  parseIssOpenNotify,
  parseIssWhereTheIss,
  parseOpenSkyStates,
  parseUsgsEarthquakes,
} from '../src/services/liveWorldService.js';
import {
  attachGramGoldEstimate,
  createMarketsService,
  parseYahooQuote,
} from '../src/services/marketsService.js';
import {
  classifyNottinghamItem,
  dedupeNottinghamItems,
} from '../src/services/nottinghamService.js';

const NOW = Date.parse('2026-12-29T17:05:00Z');

test('private network security helpers accept LAN/Tailscale/loopback and block public IPs', () => {
  assert.deepEqual(resolveHosts('127.0.0.1,192.168.1.20,100.64.0.10'), [
    '127.0.0.1',
    '192.168.1.20',
    '100.64.0.10',
  ]);
  assert.throws(() => resolveHosts('0.0.0.0'));
  assert.throws(() => resolveHosts('::'));
  assert.throws(() => resolveHosts('8.8.8.8'));

  assert.equal(isPrivateRemoteAddress('127.0.0.1'), true);
  assert.equal(isPrivateRemoteAddress('::ffff:192.168.1.21'), true);
  assert.equal(isPrivateRemoteAddress('100.64.0.42'), true);
  assert.equal(isPrivateRemoteAddress('8.8.8.8'), false);
  assert.equal(isPrivateRemoteAddress('203.0.113.42'), false);

  assert.equal(isAllowedHostHeader('192.168.1.20:8787'), true);
  assert.equal(isAllowedHostHeader('100.64.0.10:8787'), true);
  assert.equal(isAllowedHostHeader('example.invalid:8787'), false);
  assert.equal(isAllowedHostHeader('evil.example.com'), false);
});

test('marketsService parses Yahoo quotes, computes change %, derives gram gold, and handles offline/stale', async () => {
  const quote = parseYahooQuote(
    { id: 'gbptry', symbol: 'GBPTRY=X', label: 'GBP/TRY', unit: '₺', decimals: 2, kind: 'fx' },
    {
      chart: {
        result: [
          {
            meta: {
              currency: 'TRY',
              regularMarketPrice: 44.5,
              chartPreviousClose: 44.0,
              regularMarketTime: 1798563600,
            },
            indicators: { quote: [{ close: [44.0, 44.2, 44.5] }] },
          },
        ],
      },
    }
  );
  assert.equal(quote.price, 44.5);
  assert.ok(Math.abs(quote.change - 0.5) < 0.001);
  assert.ok(Math.abs(quote.changePercent - 1.136) < 0.01);
  assert.equal(quote.sparkline.length, 3);

  const pair = attachGramGoldEstimate([
    { id: 'gold', price: 3110.34768, secondary: null },
    { id: 'usdtry', price: 35, secondary: null },
  ]);
  assert.equal(pair[0].secondary.value, 3500);

  const offlineSvc = createMarketsService({
    fetchImpl: async () => {
      throw new Error('offline');
    },
    nowFn: () => NOW,
  });
  const res = await offlineSvc.getMarkets({ force: true });
  assert.equal(res.status, 'offline');
  assert.deepEqual(res.items, []);
});

test('nottinghamService classifies traffic/events/local and deduplicates', () => {
  assert.equal(classifyNottinghamItem({ title: 'M1 lane closure due to crash near Nottingham' }), 'traffic');
  assert.equal(classifyNottinghamItem({ title: 'Winter festival and market at Old Market Square' }), 'events');
  assert.equal(classifyNottinghamItem({ title: 'Council announces new library opening hours' }), 'local');

  const deduped = dedupeNottinghamItems([
    { title: 'A52 roadworks delay buses', url: 'https://bbc.co.uk/news/1?utm_source=rss', pubTimeMs: 200 },
    { title: 'A52 roadworks delay buses', url: 'https://bbc.co.uk/news/1', pubTimeMs: 100 },
  ]);
  assert.equal(deduped.length, 1);
  assert.equal(deduped[0].category, 'traffic');
});

test('liveWorldService parses OpenSky, USGS, and ISS primary/fallback cleanly', async () => {
  const planes = parseOpenSkyStates({
    states: [
      ['4068f6', 'EXS94NU ', 'United Kingdom', 0, 0, -1.24, 52.9, 5000, false, 200, 180, 0, null, 5050],
      ['000000', 'GND1', 'United Kingdom', 0, 0, -1.2, 52.9, 0, true, 0, 0, 0, null, 0],
    ],
  });
  assert.equal(planes.length, 1);
  assert.equal(planes[0].callsign, 'EXS94NU');
  assert.equal(planes[0].velocityKmh, 720);

  const quakes = parseUsgsEarthquakes({
    features: [
      {
        id: 'q1',
        properties: { mag: 4.6, place: '12 km E of Izmir', time: NOW - 10000, url: 'https://earthquake.usgs.gov/q1' },
        geometry: { coordinates: [27.1, 38.4, 10.2] },
      },
    ],
  });
  assert.equal(quakes.length, 1);
  assert.equal(quakes[0].magnitude, 4.6);

  const iss1 = parseIssWhereTheIss({ latitude: 51.2, longitude: -0.5, altitude: 420.1, velocity: 27600, timestamp: 1798563600 });
  assert.equal(iss1.source, 'WhereTheISS');

  const iss2 = parseIssOpenNotify({ iss_position: { latitude: '2.74', longitude: '-126.32' }, timestamp: 1798563600 });
  assert.equal(iss2.source, 'Open-Notify');
  assert.equal(iss2.lat, 2.74);

  const svc = createLiveWorldService({
    nowFn: () => NOW,
    fetchImpl: async (url) => {
      if (url.includes('wheretheiss')) throw new Error('timeout');
      if (url.includes('open-notify')) {
        return { ok: true, json: async () => ({ iss_position: { latitude: '10', longitude: '20' }, timestamp: 1798563600 }) };
      }
      if (url.includes('opensky')) return { ok: true, json: async () => ({ states: [] }) };
      return { ok: true, json: async () => ({ features: [] }) };
    },
  });
  const snap = await svc.getLiveWorld({ force: true });
  assert.equal(snap.status, 'ok');
  assert.equal(snap.iss.data.source, 'Open-Notify');
});

test('discoverService selects deterministic daily invention and parses Wikipedia TR events', async () => {
  const invA = selectDailyInvention(Date.parse('2026-12-29T08:00:00Z'));
  const invB = selectDailyInvention(Date.parse('2026-12-29T22:00:00Z'));
  assert.deepEqual(invA, invB);

  const events = parseWikiOnThisDay({
    events: [
      { year: 1995, text: '<b>Önemli</b> olay', pages: [{ title: 'Test', content_urls: { desktop: { page: 'https://tr.wikipedia.org/wiki/Test' } } }] },
    ],
  });
  assert.equal(events.length, 1);
  assert.equal(events[0].text, 'Önemli olay');

  const svc = createDiscoverService({
    nowFn: () => NOW,
    fetchImpl: async () => {
      throw new Error('offline');
    },
  });
  const disc = await svc.getDiscover({ force: true });
  assert.equal(disc.invention.id, invA.id);
  assert.equal(disc.onThisDayStatus, 'offline');

  const discEn = await svc.getDiscover({ force: true, lang: 'en' });
  assert.equal(discEn.lang, 'en');
  assert.equal(discEn.onThisDaySource, 'Wikipedia (EN)');
  assert.equal(discEn.invention.id, invA.id);
});

test('homeLocalService parses Home Hub metrics and Pi-hole status safely without exposing secrets', async () => {
  const parsed = parseHomeHubMetrics({
    ready: true,
    checked_at: 1798563782,
    cpu_percent: 22.7,
    memory: { total: 1000, available: 800, used: 200, percent: 20 },
    disks: [{ name: 'Sistem SSD', path: '/', percent: 17.5 }],
  });
  assert.equal(parsed.cpuPercent, 22.7);
  assert.equal(parsed.source, 'Home Server Hub');

  const ph = parsePiholeStatusText('  [✓] FTL is listening on port 53\n  [✓] Pi-hole blocking is enabled\n');
  assert.equal(ph.installed, true);
  assert.equal(ph.running, true);
  assert.equal(ph.blockingEnabled, true);

  const svc = createHomeLocalService({
    homeHubUrl: 'http://localhost:8095', catAlertDir: '/nonexistent-test-dir',
    runPiholeCmd: async () => 'FTL is listening on port 53\nPi-hole blocking is enabled',
    fetchImpl: async (url) => {
      if (url.includes('/api/metrics')) return { ok: true, json: async () => ({ ready: true, cpu_percent: 12 }) };
      if (url.includes('/api/health')) {
        return {
          ok: true,
          json: async () => ({
            services: [
              { id: 'pihole', state: 'up', ms: 9 },
              { id: 'nextcloud', state: 'redirect', ms: 42 },
            ],
          }),
        };
      }
      return { ok: true, status: 200 };
    },
  });
  const sys = await svc.getSystemStatus({ force: true });
  assert.equal(sys.status, 'ok');
  assert.equal(sys.pihole.running, true);
  assert.equal(sys.pihole.securePanelUrl, null);
  assert.ok(sys.pihole.missingStep);
  assert.equal(sys.internet.online, true);

  const home = await svc.getHomeDevices();
  assert.equal(home.devices.length, 4);
  assert.equal(home.devices[0].id, 'bambu-a1');
  assert.equal(home.devices[0].connected, false);
  assert.ok(home.devices[0].missingStep);
  assert.equal(home.devices[1].id, 'bambulab-humidity');
  assert.equal(home.devices[1].connected, false);
  assert.ok(home.devices[1].missingStep);
  assert.equal(home.devices[2].id, 'garden-watch');
  assert.equal(home.devices[2].securePanelUrl, null);
  assert.equal('lastEventAt' in home.devices[2], false);
  assert.equal(home.devices[3].id, 'zigbee-climate');
  assert.equal(home.devices[3].connected, false);
  assert.ok(home.devices[3].missingStep);

  const fam = await svc.getFamilyStatus();
  assert.equal(fam.items.length, 2);
  assert.equal(fam.items[0].id, 'queki');
  assert.equal(fam.items[0].connected, false);
  assert.ok(fam.items[0].missingStep);
  assert.equal(fam.items[1].id, 'family-calendar');
  assert.equal(fam.items[1].status, 'auth_required');
  assert.equal(fam.items[1].serviceReachable, true);
  assert.equal(fam.items[1].serviceLatencyMs, 42);
  assert.equal(fam.items[1].securePanelUrl, null);
  assert.ok(fam.items[1].missingStep);
});

test('homeLocalService caches pihole CLI and internet probe independently and bypasses on force', async () => {
  let nowMs = NOW;
  let piholeCalls = 0;
  let probeCalls = 0;
  const svc = createHomeLocalService({
    nowFn: () => nowMs,
    refreshMs: 30_000,
    piholeCliTtlMs: 90_000,
    internetProbeTtlMs: 60_000,
    homeHubUrl: 'http://localhost:8095', catAlertDir: '/nonexistent-test-dir',
    runPiholeCmd: async () => {
      piholeCalls++;
      return 'FTL is listening on port 53\nPi-hole blocking is enabled';
    },
    fetchImpl: async (url) => {
      if (url.includes('/api/metrics')) return { ok: true, json: async () => ({ ready: true, cpu_percent: 10 }) };
      if (url.includes('/api/health')) return { ok: true, json: async () => ({ services: [] }) };
      probeCalls++;
      return { ok: true, status: 200 };
    },
  });

  await svc.getSystemStatus();
  assert.equal(piholeCalls, 1);
  assert.equal(probeCalls, 1);

  // Within systemRefreshMs (30s): all cached
  nowMs += 10_000;
  await svc.getSystemStatus();
  assert.equal(piholeCalls, 1);
  assert.equal(probeCalls, 1);

  // Past systemRefreshMs (30s) but inside piholeCliTtlMs (90s) and internetProbeTtlMs (60s)
  nowMs += 25_000; // +35s total
  await svc.getSystemStatus();
  assert.equal(piholeCalls, 1);
  assert.equal(probeCalls, 1);

  // Past internetProbeTtlMs (60s) but inside piholeCliTtlMs (90s)
  nowMs += 35_000; // +70s total
  await svc.getSystemStatus();
  assert.equal(piholeCalls, 1);
  assert.equal(probeCalls, 2);

  // force=true bypasses all caches
  await svc.getSystemStatus({ force: true });
  assert.equal(piholeCalls, 2);
  assert.equal(probeCalls, 3);
});

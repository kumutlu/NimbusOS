import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveHost, resolveHttpsUrl } from '../src/config.js';
import { createAppServer } from '../src/server.js';

test('resolveHost enforces loopback-only binding', () => {
  assert.equal(resolveHost('127.0.0.1'), '127.0.0.1');
  assert.equal(resolveHost('localhost'), 'localhost');
  assert.equal(resolveHost('::1'), '::1');
  assert.throws(() => resolveHost('0.0.0.0'));
  assert.throws(() => resolveHost('192.168.1.25'));
  assert.equal(resolveHttpsUrl('https://queki.app/tablet', 'https://fallback.example/tablet'), 'https://queki.app/tablet');
  assert.equal(resolveHttpsUrl('http://insecure.example/tablet', 'https://queki.app/tablet'), 'https://queki.app/tablet');
  assert.equal(resolveHttpsUrl('javascript:alert(1)', 'https://queki.app/tablet'), 'https://queki.app/tablet');
});

test('app server serves Turkish UI and mocked API endpoints on loopback', async () => {
  const server = createAppServer({
    host: '127.0.0.1',
    persistState: false,
    weatherService: {
      getWeather: async () => ({
        status: 'ok',
        offline: false,
        location: 'Nottingham',
        source: 'Open-Meteo',
        fetchedAt: '2026-12-29T16:40:00.000Z',
        data: { weather: { temperatureC: 10.3 }, airQuality: { europeanAqi: 22, pm25: 2.1 } },
      }),
    },
    breakingService: {
      getBreaking: async () => ({
        status: 'ok',
        offline: false,
        checkedAt: '2026-12-29T16:40:00.000Z',
        displayDurationMs: 60000,
        items: [],
      }),
    },
    mediaService: {
      getMedia: async () => ({ status: 'ok', offline: false, count: 0, items: [] }),
      getImage: async () => null,
    },
    newsService: {
      getWorldNews: async () => ({
        status: 'ok',
        offline: false,
        fetchedAt: '2026-12-29T16:50:00.000Z',
        sources: [],
        breaking: [],
        items: [{ id: 'w1', title: 'Dünya haberi', source: 'BBC Türkçe', lang: 'tr', isAi: false }],
      }),
      getTechNews: async () => ({
        status: 'ok',
        offline: false,
        fetchedAt: '2026-12-29T16:50:00.000Z',
        sources: [],
        aiCount: 1,
        items: [{ id: 't1', title: 'Yapay zekâ gelişmesi', source: 'Webrazzi AI', lang: 'tr', isAi: true }],
      }),
    },
    marketsService: {
      getMarkets: async () => ({ status: 'ok', offline: false, items: [{ id: 'gbptry', price: 44.5 }] }),
    },
    nottinghamService: {
      getNottingham: async () => ({ status: 'ok', offline: false, counts: { traffic: 1, events: 0, local: 0 }, items: [] }),
    },
    liveWorldService: {
      getLiveWorld: async () => ({ status: 'ok', offline: false, aircraft: { count: 2, items: [] }, earthquakes: { count: 1, items: [] }, iss: { status: 'ok', data: null } }),
    },
    discoverService: {
      getDiscover: async () => ({ status: 'ok', invention: { id: 'mri', name: 'MR' }, onThisDay: [], facts: [] }),
    },
    homeLocalService: {
      getHomeDevices: async () => ({ status: 'ok', devices: [] }),
      getFamilyStatus: async () => ({ status: 'ok', items: [] }),
      getSystemStatus: async () => ({ status: 'ok', server: { cpuPercent: 10 }, pihole: { running: true }, internet: { online: true } }),
    },
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    const htmlRes = await fetch(`${base}/`);
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.match(html, /lang="en"/);
    assert.match(html, /BREAKING NEWS/);
    assert.match(html, /My Tasks/);
    assert.match(html, /https:\/\/queki\.app\/tablet/);
    assert.match(html, /Markets/);
    assert.match(html, /More/);
    assert.match(html, /notif-bell-btn/);
    assert.match(html, /live-activity-capsule/);
    assert.match(html, /settings-sheet/);

    const health = await (await fetch(`${base}/api/health`)).json();
    assert.equal(health.ok, true);
    assert.equal(health.host, '127.0.0.1');
    assert.equal(health.quekiTabletUrl, 'https://queki.app/tablet');

    const notifs = await (await fetch(`${base}/api/notifications?deviceId=test-dev`)).json();
    assert.equal(notifs.unreadCount, 0);
    assert.deepEqual(notifs.items, []);

    const acts = await (await fetch(`${base}/api/activities`)).json();
    assert.equal(acts.bambu, null);

    const rules = await (await fetch(`${base}/api/preferences/rules`)).json();
    assert.equal(rules.version, 4);

    // Reject unsupported HTTP methods on read-only endpoints
    const badMethod = await fetch(`${base}/api/weather`, { method: 'POST' });
    assert.equal(badMethod.status, 405);

    const weather = await (await fetch(`${base}/api/weather`)).json();
    assert.equal(weather.location, 'Nottingham');
    assert.equal(weather.data.airQuality.europeanAqi, 22);

    const breaking = await (await fetch(`${base}/api/breaking`)).json();
    assert.deepEqual(breaking.items, []);

    const world = await (await fetch(`${base}/api/news/world`)).json();
    assert.equal(world.items[0].source, 'BBC Türkçe');

    const tech = await (await fetch(`${base}/api/news/tech`)).json();
    assert.equal(tech.aiCount, 1);
    assert.equal(tech.items[0].isAi, true);

    assert.equal((await (await fetch(`${base}/api/markets`)).json()).items[0].id, 'gbptry');
    assert.equal((await (await fetch(`${base}/api/nottingham`)).json()).counts.traffic, 1);
    assert.equal((await (await fetch(`${base}/api/live-world`)).json()).aircraft.count, 2);
    assert.equal((await (await fetch(`${base}/api/discover`)).json()).invention.id, 'mri');
    assert.equal((await (await fetch(`${base}/api/home`)).json()).status, 'ok');
    assert.equal((await (await fetch(`${base}/api/family`)).json()).status, 'ok');
    assert.equal((await (await fetch(`${base}/api/system`)).json()).pihole.running, true);

    const faviconRes = await fetch(`${base}/favicon.ico`);
    assert.equal(faviconRes.status, 204);

    const facts = await (await fetch(`${base}/api/facts`)).json();
    assert.ok(facts.count >= 25);

    const badImg = await fetch(`${base}/api/media/image/..%2Fsecret`);
    assert.ok(badImg.status === 400 || badImg.status === 404);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

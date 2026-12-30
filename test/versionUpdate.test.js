import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import {
  buildCacheBustUrl,
  cleanCacheBustUrl,
  shouldAutoReload,
} from '../public/versionGuard.js';
import { computePublicAssetVersion, createAppServer } from '../src/server.js';
import { PUBLIC_DIR } from '../src/config.js';

function request(port, reqPath, method = 'GET') {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: reqPath, method }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    req.end();
  });
}

test('server exposes /api/version, injects version meta + ?v= into HTML, and sends no-store on app assets', async () => {
  const expectedVer = await computePublicAssetVersion(PUBLIC_DIR);
  assert.match(expectedVer, /^[0-9a-f]{12}$/);

  const server = createAppServer({ persistState: false, host: '127.0.0.1' });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  try {
    const vRes = await request(port, '/api/version');
    assert.equal(vRes.status, 200);
    assert.match(String(vRes.headers['cache-control']), /no-store/);
    const vJson = JSON.parse(vRes.body);
    assert.equal(vJson.ok, true);
    assert.equal(vJson.version, expectedVer);

    const htmlRes = await request(port, '/');
    assert.equal(htmlRes.status, 200);
    assert.match(String(htmlRes.headers['cache-control']), /no-store/);
    assert.equal(htmlRes.headers['x-app-version'], expectedVer);
    assert.ok(htmlRes.body.includes(`<meta name="nottingham-app-version" content="${expectedVer}" />`));
    assert.ok(htmlRes.body.includes(`/styles.css?v=${expectedVer}`));
    assert.ok(htmlRes.body.includes(`/app.js?v=${expectedVer}`));

    const cssRes = await request(port, `/styles.css?v=${expectedVer}`);
    assert.equal(cssRes.status, 200);
    assert.match(String(cssRes.headers['cache-control']), /no-store/);
    assert.equal(cssRes.headers['x-app-version'], expectedVer);

    const jsRes = await request(port, `/app.js?v=${expectedVer}`);
    assert.equal(jsRes.status, 200);
    assert.match(String(jsRes.headers['cache-control']), /no-store/);
    assert.equal(jsRes.headers['x-app-version'], expectedVer);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('shouldAutoReload guards against reload loops, active typing, and recent interaction', () => {
  const now = 1_000_000;
  assert.equal(shouldAutoReload({ clientVersion: 'aaa', serverVersion: 'aaa', nowMs: now }), false);
  assert.equal(shouldAutoReload({ clientVersion: '', serverVersion: 'bbb', nowMs: now }), false);
  assert.equal(shouldAutoReload({ clientVersion: 'aaa', serverVersion: 'bbb', nowMs: now, isEditingInput: true }), false);
  assert.equal(shouldAutoReload({ clientVersion: 'aaa', serverVersion: 'bbb', nowMs: now, lastInteractionMs: now - 3000 }), false);
  assert.equal(shouldAutoReload({ clientVersion: 'aaa', serverVersion: 'bbb', nowMs: now, lastReloadVersion: 'bbb', lastReloadAtMs: now - 30_000 }), false);
  assert.equal(shouldAutoReload({ clientVersion: 'aaa', serverVersion: 'bbb', nowMs: now, lastReloadVersion: 'bbb', lastReloadAtMs: now - 90_000 }), true);
  assert.equal(shouldAutoReload({ clientVersion: 'aaa', serverVersion: 'bbb', nowMs: now, lastInteractionMs: now - 12_000 }), true);

  const busted = buildCacheBustUrl('http://192.168.1.20:8787/#world', 'abc123');
  assert.equal(busted, 'http://192.168.1.20:8787/?_v=abc123#world');
  assert.equal(cleanCacheBustUrl(busted), '/#world');
  assert.equal(cleanCacheBustUrl('http://192.168.1.20:8787/'), null);
});

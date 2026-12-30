import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AMBIENT_TIMEOUT_MS,
  loadAmbientEnabled,
  saveAmbientEnabled,
  shouldEnterAmbient,
} from '../public/ambientMode.js';

function memoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
  };
}

test('ambient mode defaults to enabled and persists toggles', () => {
  const storage = memoryStorage();
  assert.equal(loadAmbientEnabled(storage), true);
  assert.equal(saveAmbientEnabled(false, storage), false);
  assert.equal(loadAmbientEnabled(storage), false);
  assert.equal(saveAmbientEnabled(true, storage), true);
  assert.equal(loadAmbientEnabled(storage), true);
});

test('shouldEnterAmbient respects tab, sheets, breaking news, sleep, and 60s timeout', () => {
  assert.equal(AMBIENT_TIMEOUT_MS, 60_000);
  assert.equal(
    shouldEnterAmbient({
      enabled: true,
      activeTab: 'home',
      hasOpenSheet: false,
      hasBreaking: false,
      isSleeping: false,
      idleMs: 60_000,
    }),
    true,
  );
  assert.equal(
    shouldEnterAmbient({ enabled: false, activeTab: 'home', idleMs: 120_000 }),
    false,
  );
  assert.equal(
    shouldEnterAmbient({ enabled: true, activeTab: 'home', idleMs: 59_999 }),
    false,
  );
  assert.equal(
    shouldEnterAmbient({ enabled: true, activeTab: 'world', idleMs: 120_000 }),
    false,
  );
  assert.equal(
    shouldEnterAmbient({ enabled: true, activeTab: 'home', hasOpenSheet: true, idleMs: 120_000 }),
    false,
  );
  assert.equal(
    shouldEnterAmbient({ enabled: true, activeTab: 'home', hasBreaking: true, idleMs: 120_000 }),
    false,
  );
  assert.equal(
    shouldEnterAmbient({ enabled: true, activeTab: 'home', isSleeping: true, idleMs: 120_000 }),
    false,
  );
});

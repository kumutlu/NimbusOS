import assert from 'node:assert/strict';
import test from 'node:test';
import {
  APPEARANCE_STORAGE_KEY,
  APPEARANCES,
  DEFAULT_APPEARANCE,
  isEditorialNewsContext,
  loadAppearance,
  normalizeAppearance,
  resolveEffectiveAppearance,
  saveAppearance,
  themeColorForAppearance,
} from '../public/appearance.js';

function createMemoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
  };
}

test('appearance defaults to smart and normalizes valid/invalid inputs', () => {
  assert.deepEqual(APPEARANCES, ['smart', 'soft', 'glass', 'paper', 'night']);
  assert.equal(DEFAULT_APPEARANCE, 'smart');
  assert.equal(normalizeAppearance('smart'), 'smart');
  assert.equal(normalizeAppearance('soft'), 'soft');
  assert.equal(normalizeAppearance('paper'), 'paper');
  assert.equal(normalizeAppearance('  NIGHT '), 'night');
  assert.equal(normalizeAppearance('unknown'), 'smart');
  assert.equal(normalizeAppearance(null), 'smart');
});

test('smart appearance resolves Home=soft, News=paper in day, and auto night at night', () => {
  assert.equal(isEditorialNewsContext('world', 'launcher'), true);
  assert.equal(isEditorialNewsContext('tech', 'launcher'), true);
  assert.equal(isEditorialNewsContext('more', 'nottingham'), true);
  assert.equal(isEditorialNewsContext('more', 'home'), false);
  assert.equal(isEditorialNewsContext('home', 'launcher'), false);

  assert.equal(resolveEffectiveAppearance({ appearance: 'smart', activeTab: 'home', isNight: false }), 'soft');
  assert.equal(resolveEffectiveAppearance({ appearance: 'smart', activeTab: 'markets', isNight: false }), 'soft');
  assert.equal(resolveEffectiveAppearance({ appearance: 'smart', activeTab: 'more', activeApp: 'home', isNight: false }), 'soft');
  assert.equal(resolveEffectiveAppearance({ appearance: 'smart', activeTab: 'world', isNight: false }), 'paper');
  assert.equal(resolveEffectiveAppearance({ appearance: 'smart', activeTab: 'tech', isNight: false }), 'paper');
  assert.equal(resolveEffectiveAppearance({ appearance: 'smart', activeTab: 'more', activeApp: 'nottingham', isNight: false }), 'paper');
  assert.equal(resolveEffectiveAppearance({ appearance: 'smart', activeTab: 'home', isNight: true }), 'night');
  assert.equal(resolveEffectiveAppearance({ appearance: 'smart', activeTab: 'world', isNight: true }), 'night');

  // Manual overrides stay preserved
  assert.equal(resolveEffectiveAppearance({ appearance: 'soft', activeTab: 'world', isNight: true }), 'soft');
  assert.equal(resolveEffectiveAppearance({ appearance: 'paper', activeTab: 'home', isNight: true }), 'paper');
  assert.equal(resolveEffectiveAppearance({ appearance: 'glass', activeTab: 'world', isNight: false }), 'glass');
  assert.equal(resolveEffectiveAppearance({ appearance: 'night', activeTab: 'tech', isNight: false }), 'night');
});

test('loadAppearance and saveAppearance persist safely in storage', () => {
  const store = createMemoryStorage();
  assert.equal(loadAppearance(store), 'smart');
  assert.equal(saveAppearance('paper', store), 'paper');
  assert.equal(store.getItem(APPEARANCE_STORAGE_KEY), 'paper');
  assert.equal(loadAppearance(store), 'paper');
  assert.equal(saveAppearance('invalid', store), 'smart');
  assert.equal(loadAppearance(store), 'smart');

  const broken = {
    getItem() { throw new Error('blocked'); },
    setItem() { throw new Error('blocked'); },
  };
  assert.equal(loadAppearance(broken), 'smart');
  assert.equal(saveAppearance('night', broken), 'night');
});

test('themeColorForAppearance returns appropriate browser chrome colors', () => {
  assert.equal(themeColorForAppearance('soft', false), '#e5e8ec');
  assert.equal(themeColorForAppearance('smart', false), '#e5e8ec');
  assert.equal(themeColorForAppearance('glass', false), '#081422');
  assert.equal(themeColorForAppearance('glass', true), '#05080f');
  assert.equal(themeColorForAppearance('paper', false), '#eff2f7');
  assert.equal(themeColorForAppearance('paper', true), '#e5e0d4');
  assert.equal(themeColorForAppearance('night', false), '#171b22');
  assert.equal(themeColorForAppearance('smart', true), '#171b22');
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { isEditorialNewsContext, resolveEffectiveAppearance } from '../public/appearance.js';
import { createDefaultV4Prefs } from '../public/deviceStore.js';
import { isDndActive, shouldPlaySound, shouldShowBanner } from '../public/dnd.js';
import { mergeNewsFeeds } from '../public/personalisation.js';

test('manual DND toggle silences banners and sounds immediately regardless of quiet hours', () => {
  const noon = new Date('2027-01-01T12:00:00Z');
  const criticalNotif = { severity: 'critical', category: 'printer' };
  const defaults = createDefaultV4Prefs();
  assert.equal(defaults.dnd.manualActive, false);
  assert.equal(defaults.news.section, 'all');

  assert.equal(isDndActive(noon, { ...defaults.dnd, manualActive: false }, 'Europe/London'), false);
  assert.equal(shouldShowBanner(criticalNotif, { ...defaults.dnd, manualActive: false }, noon, 'Europe/London', true), true);

  assert.equal(isDndActive(noon, { ...defaults.dnd, manualActive: true }, 'Europe/London'), true);
  assert.equal(shouldShowBanner(criticalNotif, { ...defaults.dnd, manualActive: true }, noon, 'Europe/London', true), false);
  assert.equal(shouldPlaySound(criticalNotif, { ...defaults.dnd, manualActive: true }, noon, 'Europe/London', true), false);

  const night = new Date('2027-01-01T23:30:00Z');
  assert.equal(isDndActive(night, { ...defaults.dnd, enabled: true, manualActive: false }, 'Europe/London'), true);
  // Scheduled quiet hours still respect allowCritical override
  assert.equal(shouldShowBanner(criticalNotif, { ...defaults.dnd, enabled: true, manualActive: false, allowCritical: true }, night, 'Europe/London', true), true);
});

test('mergeNewsFeeds deduplicates across World and Tech, merges isAi flag, and sorts newest first', () => {
  const world = [
    {
      title: 'Shared AI Story',
      url: 'https://example.com/ai-story?utm_source=rss',
      publishedAt: '2027-01-01T09:00:00Z',
      isAi: false,
      description: 'World summary',
    },
    {
      title: 'World Exclusive',
      url: 'https://example.com/world-only',
      publishedAt: '2027-01-01T08:00:00Z',
      isAi: false,
    },
  ];
  const tech = [
    {
      title: 'Shared AI Story',
      url: 'https://www.example.com/ai-story/',
      publishedAt: '2027-01-01T09:05:00Z',
      isAi: true,
      imageUrl: 'https://cdn.example.com/img.jpg',
    },
    {
      title: 'Tech Exclusive',
      url: 'https://example.com/tech-only',
      publishedAt: '2027-01-01T10:00:00Z',
      isAi: true,
    },
  ];
  const merged = mergeNewsFeeds(world, tech);
  assert.equal(merged.length, 3);
  assert.equal(merged[0].title, 'Tech Exclusive');
  assert.equal(merged[0].feedSection, 'tech');
  assert.equal(merged[1].title, 'Shared AI Story');
  assert.equal(merged[1].isAi, true);
  assert.equal(merged[1].imageUrl, 'https://cdn.example.com/img.jpg');
  assert.equal(merged[1].description, 'World summary');
  assert.equal(merged[2].title, 'World Exclusive');
  assert.equal(merged[2].feedSection, 'world');
});

test('isEditorialNewsContext recognizes unified news tab in smart appearance', () => {
  assert.equal(isEditorialNewsContext('news'), true);
  assert.equal(resolveEffectiveAppearance({ appearance: 'smart', activeTab: 'news', isNight: false }), 'paper');
  assert.equal(resolveEffectiveAppearance({ appearance: 'smart', activeTab: 'news', isNight: true }), 'night');
});

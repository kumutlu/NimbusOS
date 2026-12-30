import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canonicalItemId,
  createBreakingService,
  isExplicitBreakingItem,
  parseRssItems,
  selectActiveBreakingItems,
  stripBreakingPrefix,
} from '../src/services/breakingService.js';

const NOW = Date.parse('2026-12-29T16:40:00Z');

test('explicit breaking detection accepts explicit prefixes and breaking category', () => {
  assert.equal(isExplicitBreakingItem({ title: 'BREAKING: Major transit shutdown in London' }), true);
  assert.equal(isExplicitBreakingItem({ title: 'Breaking news: Emergency alert issued' }), true);
  assert.equal(isExplicitBreakingItem({ title: '[Breaking] Power outage hits region' }), true);
  assert.equal(
    isExplicitBreakingItem({ title: 'Severe storm warning', categories: ['UK', 'Breaking'] }),
    true
  );
  assert.equal(
    isExplicitBreakingItem({ title: 'Update on rail network', categories: ['Breaking News'] }),
    true
  );
  assert.equal(
    isExplicitBreakingItem({
      title: 'Airport closed temporarily',
      description: 'Breaking: All departures halted until further notice.',
    }),
    true
  );
});

test('explicit breaking detection rejects non-breaking uses of the word breaking', () => {
  const falsePositives = [
    { title: 'Record-breaking snowfall blankets Scotland' },
    { title: 'Heart-breaking tribute paid to volunteer' },
    { title: 'Breaking silence after years of inquiry' },
    { title: 'Breaking down barriers in rural healthcare' },
    { title: 'Law-breaking drivers face stiffer fines' },
    { title: 'Thieves caught breaking into museum overnight' },
    { title: 'Watch: Ice-breaking ship reaches Antarctic station', description: 'Record-breaking trip.' },
  ];

  for (const item of falsePositives) {
    assert.equal(isExplicitBreakingItem(item), false, `Should reject: ${item.title}`);
  }
});

test('stripBreakingPrefix cleans redundant BBC breaking label', () => {
  assert.equal(stripBreakingPrefix('BREAKING: Major flood alert'), 'Major flood alert');
  assert.equal(stripBreakingPrefix('Breaking news - Rail lines closed'), 'Rail lines closed');
  assert.equal(stripBreakingPrefix('[Breaking] Airport resumes flights'), 'Airport resumes flights');
  assert.equal(stripBreakingPrefix('Normal headline'), 'Normal headline');
});

test('parseRssItems parses CDATA, entities, and categories cleanly', () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
  <rss version="2.0"><channel>
    <item>
      <title><![CDATA[BREAKING: UK &amp; EU sign &quot;emergency&quot; pact]]></title>
      <description><![CDATA[Details to follow &amp; live updates.]]></description>
      <link>https://www.bbc.co.uk/news/articles/abc123?at_medium=RSS&amp;at_campaign=rss</link>
      <guid>https://www.bbc.co.uk/news/articles/abc123#0</guid>
      <pubDate>Tue, 29 Dec 2026 16:30:00 GMT</pubDate>
      <category><![CDATA[Breaking]]></category>
      <category>UK</category>
    </item>
  </channel></rss>`;

  const items = parseRssItems(xml, 'BBC UK');
  assert.equal(items.length, 1);
  assert.equal(items[0].title, 'BREAKING: UK & EU sign "emergency" pact');
  assert.deepEqual(items[0].categories, ['Breaking', 'UK']);
  assert.equal(items[0].source, 'BBC UK');
});

test('parseRssItems safely handles malformed or empty XML', () => {
  assert.deepEqual(parseRssItems('', 'BBC UK'), []);
  assert.deepEqual(parseRssItems('<rss><broken', 'BBC UK'), []);
  assert.deepEqual(parseRssItems(null, 'BBC UK'), []);
});

test('selectActiveBreakingItems filters stale items, invalid dates, and deduplicates across feeds', () => {
  const items = [
    {
      title: 'BREAKING: Fresh shared headline',
      link: 'https://www.bbc.co.uk/news/articles/shared1?at_medium=RSS',
      pubDate: 'Tue, 29 Dec 2026 16:25:00 GMT',
      source: 'BBC UK',
    },
    {
      title: 'Breaking news: Fresh shared headline',
      link: 'https://www.bbc.co.uk/news/articles/shared1?at_campaign=world#0',
      pubDate: 'Tue, 29 Dec 2026 16:28:00 GMT',
      source: 'BBC World',
    },
    {
      title: 'BREAKING: Stale headline from hours ago',
      link: 'https://www.bbc.co.uk/news/articles/stale1',
      pubDate: 'Tue, 29 Dec 2026 12:00:00 GMT',
      source: 'BBC UK',
    },
    {
      title: 'BREAKING: Missing pubDate headline',
      link: 'https://www.bbc.co.uk/news/articles/nodate',
      pubDate: '',
      source: 'BBC World',
    },
    {
      title: 'Record-breaking temperatures expected this week',
      link: 'https://www.bbc.co.uk/news/articles/weather',
      pubDate: 'Tue, 29 Dec 2026 16:35:00 GMT',
      source: 'BBC UK',
    },
  ];

  const selected = selectActiveBreakingItems(items, NOW, { maxAgeMs: 90 * 60 * 1000 });
  assert.equal(selected.length, 1);
  assert.equal(selected[0].id, canonicalItemId(items[0]));
  assert.equal(selected[0].title, 'Fresh shared headline');
  assert.equal(selected[0].sourceLabel, 'BBC UK • BBC World');
  assert.equal(selected[0].publishedAt, '2026-12-29T16:28:00.000Z');
});

test('createBreakingService handles offline feeds honestly with zero fake items', async () => {
  const service = createBreakingService({
    fetchImpl: async () => {
      throw new Error('network down');
    },
    nowFn: () => NOW,
  });

  const res = await service.getBreaking();
  assert.equal(res.status, 'offline');
  assert.equal(res.offline, true);
  assert.deepEqual(res.items, []);
  assert.equal(res.sources.uk.ok, false);
  assert.equal(res.sources.world.ok, false);
});

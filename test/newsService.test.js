import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canonicalUrlKey,
  parseFeedEntries,
  sanitizeHttpUrl,
  sanitizePlainText,
} from '../src/services/feedParser.js';
import {
  createNewsService,
  dedupeAndRankNews,
  isAiNewsItem,
} from '../src/services/newsService.js';

const NOW = Date.parse('2026-12-29T16:50:00Z');

test('sanitizePlainText strips HTML, scripts, and decodes double-encoded entities safely', () => {
  const dirty =
    '<![CDATA[<script>alert(1)</script><p>Yeni &amp;#39;model&amp;#39; &amp; <b>hızlı</b> test</p>]]>';
  assert.equal(sanitizePlainText(dirty), "Yeni 'model' & hızlı test");
  assert.equal(sanitizePlainText('<img src=x onerror=alert(1)>Güvenli başlık'), 'Güvenli başlık');
  assert.equal(sanitizePlainText('A'.repeat(300), 80).endsWith('…'), true);
  assert.equal(sanitizePlainText(null), '');
});

test('sanitizeHttpUrl allows only http/https and rejects unsafe schemes', () => {
  assert.equal(
    sanitizeHttpUrl('https://www.bbc.co.uk/turkce/articles/xyz?utm_source=rss'),
    'https://www.bbc.co.uk/turkce/articles/xyz?utm_source=rss'
  );
  assert.equal(sanitizeHttpUrl('http://example.com/news'), 'http://example.com/news');
  assert.equal(sanitizeHttpUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeHttpUrl('data:text/html,<script>alert(1)</script>'), null);
  assert.equal(sanitizeHttpUrl('file:///etc/passwd'), null);
  assert.equal(sanitizeHttpUrl('/relative/path'), null);
  assert.equal(sanitizeHttpUrl(''), null);
});

test('canonicalUrlKey strips tracking params and trailing slash', () => {
  assert.equal(
    canonicalUrlKey('https://example.com/haber/?utm_source=rss&at_campaign=x#top'),
    'example.com/haber'
  );
});

test('parseFeedEntries supports both RSS 2.0 and Atom formats', () => {
  const rss = `<?xml version="1.0"?><rss version="2.0"><channel>
    <item>
      <title><![CDATA[Yapay zekâ destekli yeni işlemci duyuruldu]]></title>
      <description><![CDATA[<b>Detaylar</b> burada &amp; daha fazlası.]]></description>
      <link>https://webrazzi.com/2026/12/29/yeni-islemci/</link>
      <pubDate>Tue, 29 Dec 2026 16:00:00 GMT</pubDate>
      <category>Yapay Zeka</category>
    </item>
  </channel></rss>`;

  const atom = `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom">
    <entry>
      <title>New AI model improves reasoning</title>
      <summary type="html">&lt;p&gt;Benchmark summary here.&lt;/p&gt;</summary>
      <link rel="alternate" href="https://www.theverge.com/2026/12/29/new-ai-model" />
      <published>2026-12-29T16:15:00Z</published>
      <category term="AI" />
    </entry>
  </feed>`;

  const rssItems = parseFeedEntries(rss, { name: 'Webrazzi', lang: 'tr' });
  assert.equal(rssItems.length, 1);
  assert.equal(rssItems[0].source, 'Webrazzi');
  assert.equal(rssItems[0].description, 'Detaylar burada & daha fazlası.');
  assert.equal(rssItems[0].url, 'https://webrazzi.com/2026/12/29/yeni-islemci/');

  const atomItems = parseFeedEntries(atom, { name: 'The Verge AI', lang: 'en', defaultAi: true });
  assert.equal(atomItems.length, 1);
  assert.equal(atomItems[0].source, 'The Verge AI');
  assert.equal(atomItems[0].description, 'Benchmark summary here.');
  assert.equal(atomItems[0].url, 'https://www.theverge.com/2026/12/29/new-ai-model');
});

test('isAiNewsItem detects Turkish and English AI stories without false positives', () => {
  assert.equal(isAiNewsItem({ title: 'Türkiye’de yapay zekâ yatırımları arttı' }), true);
  assert.equal(isAiNewsItem({ title: 'OpenAI unveils faster reasoning model' }), true);
  assert.equal(isAiNewsItem({ title: 'Google Gemini güncellemesi yayınlandı' }), true);
  assert.equal(isAiNewsItem({ title: 'Can AI fix the energy grid?' }), true);
  assert.equal(isAiNewsItem({ title: 'Normal news', defaultAi: true }), true);

  assert.equal(isAiNewsItem({ title: 'Daily train service delayed due to rain' }), false);
  assert.equal(isAiNewsItem({ title: 'Fair weather expected across the Midlands' }), false);
  assert.equal(isAiNewsItem({ title: 'Official said details remain unclear' }), false);
});

test('dedupeAndRankNews deduplicates shared URLs, merges AI flag, and prioritizes Turkish sources', () => {
  const entries = [
    {
      title: 'Tipsy raises $30M',
      description: 'Short',
      url: 'https://webrazzi.com/2026/12/29/tipsy?utm_source=feed',
      source: 'Webrazzi',
      lang: 'tr',
      pubTimeMs: Date.parse('2026-12-29T14:00:00Z'),
      publishedAt: '2026-12-29T14:00:00.000Z',
      defaultAi: false,
    },
    {
      title: 'Tipsy raises $30M',
      description: 'Much longer AI-focused description here',
      url: 'https://webrazzi.com/2026/12/29/tipsy/',
      source: 'Webrazzi AI',
      lang: 'tr',
      pubTimeMs: Date.parse('2026-12-29T14:05:00Z'),
      publishedAt: '2026-12-29T14:05:00.000Z',
      defaultAi: true,
    },
    {
      title: 'Global chip update',
      description: 'English article slightly newer than Turkish article',
      url: 'https://bbc.co.uk/news/tech-chip',
      source: 'BBC Technology',
      lang: 'en',
      pubTimeMs: Date.parse('2026-12-29T16:30:00Z'),
      publishedAt: '2026-12-29T16:30:00.000Z',
      defaultAi: false,
    },
  ];

  const ranked = dedupeAndRankNews(entries, { nowMs: NOW });
  assert.equal(ranked.length, 2);
  assert.equal(ranked[0].lang, 'tr');
  assert.equal(ranked[0].isAi, true);
  assert.equal(ranked[0].description, 'Much longer AI-focused description here');
  assert.equal(ranked[1].source, 'BBC Technology');
});

test('createNewsService transitions cleanly between offline, live, and stale with zero fake items', async () => {
  let online = false;
  let clock = NOW;

  const feeds = {
    world: [{ id: 'bbc-tr', name: 'BBC Türkçe', url: 'https://example.test/world.xml', lang: 'tr' }],
    tech: [{ id: 'webrazzi', name: 'Webrazzi', url: 'https://example.test/tech.xml', lang: 'tr' }],
  };

  const sampleXml = `<rss version="2.0"><channel><item>
    <title>Yeni yapay zekâ duyurusu</title>
    <description>Kısa açıklama.</description>
    <link>https://example.test/article-1</link>
    <pubDate>Tue, 29 Dec 2026 16:40:00 GMT</pubDate>
  </item></channel></rss>`;

  const service = createNewsService({
    feeds,
    refreshMs: 1000,
    nowFn: () => clock,
    breakingService: {
      getBreaking: async () => ({ items: [] }),
    },
    fetchImpl: async () => {
      if (!online) throw new Error('network down');
      return { ok: true, text: async () => sampleXml };
    },
  });

  const initial = await service.getWorldNews({ force: true });
  assert.equal(initial.status, 'offline');
  assert.equal(initial.offline, true);
  assert.deepEqual(initial.items, []);
  assert.deepEqual(initial.breaking, []);

  online = true;
  clock += 5000;
  const liveTech = await service.getTechNews({ force: true });
  assert.equal(liveTech.status, 'ok');
  assert.equal(liveTech.aiCount, 1);
  assert.equal(liveTech.items.length, 1);

  online = false;
  clock += 5000;
  const staleTech = await service.getTechNews({ force: true });
  assert.equal(staleTech.status, 'stale');
  assert.equal(staleTech.offline, true);
  assert.equal(staleTech.items.length, 1);
});

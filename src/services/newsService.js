import crypto from 'node:crypto';
import { NEWS_FEEDS, TIMINGS, USER_AGENT } from '../config.js';
import { canonicalUrlKey, parseFeedEntries } from './feedParser.js';

const AI_TR_RE =
  /yapay\s+zek[aâ]|büyük\s+dil\s+model|üretken\s+yapay|makine\s+öğren|derin\s+öğren|sinir\s+ağı|otonom\s+ajan/i;

const AI_EN_RE =
  /\b(artificial\s+intelligence|generative\s+ai|machine\s+learning|deep\s+learning|neural\s+network|foundation\s+model|agentic|llm|llms|agi|openai|chatgpt|gpt-?\d|anthropic|claude|gemini|deepmind|deepseek|mistral|perplexity|midjourney|copilot|sora|llama\s?\d)\b/i;

const AI_ACRONYM_RE = /(?:^|[\s(\["'“‘\/-])AI(?:$|[\s)\]"'”’.,:;!?\/-])/;

export function isAiNewsItem(item) {
  if (!item || typeof item !== 'object') return false;
  if (item.defaultAi === true) return true;

  const fields = [
    item.title || '',
    item.description || '',
    ...(Array.isArray(item.categories) ? item.categories : []),
  ];

  for (const field of fields) {
    if (typeof field !== 'string' || !field) continue;
    if (AI_TR_RE.test(field) || AI_EN_RE.test(field) || AI_ACRONYM_RE.test(field)) {
      return true;
    }
  }
  return false;
}

function normalizedTitleKey(title) {
  return String(title || '')
    .toLocaleLowerCase('tr-TR')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function makeItemId(key) {
  return crypto.createHash('sha1').update(key).digest('hex').slice(0, 14);
}

const TOPIC_PATTERNS = [
  ['ai', /yapay\s+zek[aâ]|\b(ai|llm|openai|chatgpt|anthropic|claude|deepmind|gemini|generative\s+ai|machine\s+learning)\b/i],
  ['openai', /\b(openai|chatgpt|gpt-?\d|sora)\b/i],
  ['anthropic', /\b(anthropic|claude)\b/i],
  ['deepmind', /\b(deepmind|google\s+ai|gemini)\b/i],
  ['apple', /\b(apple|iphone|ipad|macbook|ios|macos|vision\s+pro)\b/i],
  ['microsoft', /\b(microsoft|windows|azure|copilot|xbox)\b/i],
  ['robotics', /\b(robot|robotics|humanoid|robotik)\b/i],
  ['space', /\b(nasa|spacex|space|rocket|orbit|moon|mars|uzay|uydu)\b/i],
  ['3dprinting', /\b(3d\s+print|bambu\s+lab|filament|3b\s+yazıcı)\b/i],
  ['smarthome', /\b(smart\s+home|home\s+assistant|zigbee|matter|akıllı\s+ev)\b/i],
  ['iot', /\b(iot|internet\s+of\s+things|sensor|mqtt)\b/i],
  ['bms', /\b(bms|building\s+management|hvac|bacnet|modbus)\b/i],
  ['cybersecurity', /\b(cyber|hack|breach|ransomware|security|siber|güvenlik)\b/i],
  ['software', /\b(software|developer|programming|open\s+source|linux|javascript|python|yazılım)\b/i],
  ['ev', /\b(electric\s+vehicle|ev\b|tesla|rivian|byd|elektrikli\s+araç)\b/i],
  ['automotive', /\b(car|automotive|ford|bmw|toyota|otomobil|araç)\b/i],
  ['startups', /\b(startup|venture|funding|seed\s+round|girişim|yatırım)\b/i],
  ['semiconductors', /\b(chip|semiconductor|nvidia|tsmc|intel|amd|çip)\b/i],
  ['energy', /\b(solar|wind\s+power|battery|renewable|enerji|güneş)\b/i],
  ['economy', /\b(economy|inflation|bank|rate|gdp|ekonomi|enflasyon|faiz)\b/i],
  ['business', /\b(market|company|stock|earnings|profit|business|şirket|piyasa)\b/i],
  ['politics', /\b(election|government|parliament|president|minister|policy|seçim|hükümet|meclis)\b/i],
  ['science', /\b(science|study|research|physics|biology|bilim|araştırma)\b/i],
  ['environment', /\b(climate|weather|storm|flood|emissions|iklim|çevre)\b/i],
  ['health', /\b(health|hospital|vaccine|medical|cancer|sağlık|tıp)\b/i],
  ['education', /\b(school|university|student|education|okul|üniversite|eğitim)\b/i],
  ['sports', /\b(football|premier\s+league|match|olympic|f1|spor|futbol)\b/i],
  ['culture', /\b(film|music|book|art|museum|kültür|sanat|sinema)\b/i],
];

const SOURCE_COUNTRIES = {
  'bbc-tr': ['tr', 'gb', 'world'],
  'dw-tr': ['tr', 'de', 'europe', 'world'],
  'euronews-tr': ['tr', 'europe', 'world'],
  'bbc-world': ['gb', 'world'],
  'guardian-world': ['gb', 'world'],
  'webrazzi-ai': ['tr', 'world'],
  'webrazzi': ['tr', 'world'],
  'technopat': ['tr'],
  'webtekno': ['tr'],
  'bbc-tech': ['gb', 'world'],
  'techcrunch-ai': ['us', 'world'],
  'verge-ai': ['us', 'world'],
  'mit-tech': ['us', 'world'],
  'openai-news': ['us', 'world'],
};

function classifyTopics(entry, isAi) {
  const topics = new Set();
  if (isAi) topics.add('ai');
  const text = `${entry.title || ''} ${entry.description || ''} ${(entry.categories || []).join(' ')}`;
  for (const [id, re] of TOPIC_PATTERNS) {
    if (re.test(text)) topics.add(id);
  }
  return [...topics];
}

function classifyCountries(entry) {
  const base = new Set(SOURCE_COUNTRIES[entry.sourceId] || (entry.lang === 'tr' ? ['tr', 'world'] : ['world']));
  const text = `${entry.title || ''} ${entry.description || ''}`;
  if (/\b(uk|britain|british|england|london|nottingham|ingiltere)\b/i.test(text)) base.add('gb');
  if (/\b(turkey|türkiye|turkish|ankara|istanbul)\b/i.test(text)) base.add('tr');
  if (/\b(us|u\.s\.|america|washington|white\s+house|abd)\b/i.test(text)) base.add('us');
  if (/\b(germany|berlin|almanya)\b/i.test(text)) base.add('de');
  if (/\b(france|paris|fransa)\b/i.test(text)) base.add('fr');
  if (/\b(europe|eu|brussels|avrupa)\b/i.test(text)) base.add('europe');
  if (/\b(middle\s+east|gaza|israel|iran|ortadoğu)\b/i.test(text)) base.add('middle-east');
  if (/\b(china|japan|india|korea|asia|çin|japonya|asya)\b/i.test(text)) base.add('asia');
  return [...base];
}

export function dedupeAndRankNews(
  entries,
  {
    maxPerSource = 9,
    maxTotal = 30,
    turkishBoostMs = 6 * 3600 * 1000,
    nowMs = Date.now(),
  } = {}
) {
  const bySource = new Map();
  for (const entry of entries) {
    if (!entry || !entry.title) continue;
    const src = entry.source || 'Kaynak';
    if (!bySource.has(src)) bySource.set(src, []);
    bySource.get(src).push(entry);
  }

  const capped = [];
  for (const list of bySource.values()) {
    list.sort((a, b) => (b.pubTimeMs || 0) - (a.pubTimeMs || 0));
    capped.push(...list.slice(0, maxPerSource));
  }

  const byUrl = new Map();
  const byTitle = new Map();
  const merged = [];

  for (const entry of capped) {
    const urlKey = canonicalUrlKey(entry.url);
    const titleKey = normalizedTitleKey(entry.title);
    const existing = (urlKey && byUrl.get(urlKey)) || (titleKey && byTitle.get(titleKey)) || null;
    const isAi = isAiNewsItem(entry);

    if (existing) {
      existing.isAi = existing.isAi || isAi;
      if ((entry.description || '').length > (existing.description || '').length) {
        existing.description = entry.description;
      }
      if (!existing.url && entry.url) {
        existing.url = entry.url;
      }
      if (!existing.imageUrl && entry.imageUrl) {
        existing.imageUrl = entry.imageUrl;
      }
      if (entry.lang === 'tr' && existing.lang !== 'tr') {
        existing.lang = 'tr';
        existing.source = entry.source;
        existing.title = entry.title;
      }
      const incomingTime = entry.pubTimeMs ? Math.min(entry.pubTimeMs, nowMs) : 0;
      if (incomingTime > existing._clampedTime) {
        existing._clampedTime = incomingTime;
        existing.publishedAt = entry.publishedAt;
      }
      continue;
    }

    const clampedTime = entry.pubTimeMs ? Math.min(entry.pubTimeMs, nowMs) : 0;
    const topics = classifyTopics(entry, isAi);
    const countries = classifyCountries(entry);
    const record = {
      id: makeItemId(urlKey || titleKey || `${entry.source}:${entry.title}`),
      title: entry.title,
      description: entry.description || '',
      url: entry.url || null,
      imageUrl: entry.imageUrl || null,
      source: entry.source || 'Kaynak',
      sourceId: entry.sourceId || null,
      lang: entry.lang || 'en',
      publishedAt: entry.publishedAt || null,
      isAi,
      topics,
      countries,
      _clampedTime: clampedTime,
    };

    if (urlKey) byUrl.set(urlKey, record);
    if (titleKey) byTitle.set(titleKey, record);
    merged.push(record);
  }

  merged.sort((a, b) => {
    const scoreA = a._clampedTime + (a.lang === 'tr' ? turkishBoostMs : 0);
    const scoreB = b._clampedTime + (b.lang === 'tr' ? turkishBoostMs : 0);
    return scoreB - scoreA;
  });

  return merged.slice(0, maxTotal).map(({ _clampedTime, ...pub }) => pub);
}

async function fetchFeedXml(url, fetchImpl, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.8',
      },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

export function createNewsService(options = {}) {
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const nowFn = options.nowFn || (() => Date.now());
  const refreshMs = options.refreshMs ?? TIMINGS.newsRefreshMs;
  const timeoutMs = options.timeoutMs ?? TIMINGS.fetchTimeoutMs;
  const feeds = options.feeds || NEWS_FEEDS;
  const breakingService = options.breakingService || null;

  const caches = {
    world: { lastGood: null, lastAttemptMs: 0, lastAttemptAt: null, inFlight: null },
    tech: { lastGood: null, lastAttemptMs: 0, lastAttemptAt: null, inFlight: null },
  };

  async function fetchCategory(category) {
    const cache = caches[category];
    const feedList = feeds[category] || [];
    const nowMs = nowFn();
    const attemptIso = new Date(nowMs).toISOString();
    cache.lastAttemptMs = nowMs;
    cache.lastAttemptAt = attemptIso;

    const results = await Promise.allSettled(
      feedList.map((f) => fetchFeedXml(f.url, fetchImpl, timeoutMs))
    );

    const entries = [];
    const sources = [];
    let okCount = 0;

    for (let i = 0; i < feedList.length; i++) {
      const feedMeta = feedList[i];
      const res = results[i];
      if (res.status === 'fulfilled') {
        const parsed = parseFeedEntries(res.value, feedMeta);
        entries.push(...parsed);
        okCount++;
        sources.push({ id: feedMeta.id, name: feedMeta.name, lang: feedMeta.lang, ok: true, count: parsed.length });
      } else {
        sources.push({
          id: feedMeta.id,
          name: feedMeta.name,
          lang: feedMeta.lang,
          ok: false,
          count: 0,
          error: res.reason?.message || 'bağlantı hatası',
        });
      }
    }

    const ranked = dedupeAndRankNews(entries, {
      maxPerSource: category === 'world' ? 10 : 8,
      maxTotal: 32,
      turkishBoostMs: 6 * 3600 * 1000,
      nowMs,
    });

    const availableSources = feedList.map((f) => ({ id: f.id, name: f.name, lang: f.lang, defaultAi: Boolean(f.defaultAi) }));
    if (okCount > 0 && ranked.length > 0) {
      const status = okCount === feedList.length ? 'ok' : 'partial';
      const payload = {
        status,
        offline: false,
        fetchedAt: attemptIso,
        lastAttemptAt: attemptIso,
        sources,
        availableSources,
        ...(category === 'tech' ? { aiCount: ranked.filter((item) => item.isAi).length } : {}),
        items: ranked,
      };
      cache.lastGood = payload;
      return payload;
    }

    if (cache.lastGood) {
      return {
        ...cache.lastGood,
        status: 'stale',
        offline: okCount === 0,
        lastAttemptAt: attemptIso,
        sources,
      };
    }

    return {
      status: 'offline',
      offline: true,
      fetchedAt: null,
      lastAttemptAt: attemptIso,
      sources,
      ...(category === 'tech' ? { aiCount: 0 } : {}),
      items: [],
    };
  }

  async function getCategory(category, { force = false } = {}) {
    const cache = caches[category];
    const age = nowFn() - cache.lastAttemptMs;
    if (!force && cache.lastAttemptMs > 0 && age < refreshMs && cache.lastGood) {
      return cache.lastGood;
    }
    if (!cache.inFlight) {
      cache.inFlight = fetchCategory(category).finally(() => {
        cache.inFlight = null;
      });
    }
    return cache.inFlight;
  }

  function sortForLang(payload, lang) {
    if (!payload || !Array.isArray(payload.items) || lang !== 'en') return payload;
    const boostMs = 6 * 3600 * 1000;
    const sorted = [...payload.items].sort((a, b) => {
      const tA = a.publishedAt ? Date.parse(a.publishedAt) || 0 : 0;
      const tB = b.publishedAt ? Date.parse(b.publishedAt) || 0 : 0;
      const scoreA = tA + (a.lang === 'en' ? boostMs : 0);
      const scoreB = tB + (b.lang === 'en' ? boostMs : 0);
      return scoreB - scoreA;
    });
    return { ...payload, items: sorted };
  }

  async function getWorldNews({ force = false, lang = 'tr' } = {}) {
    const [feedPayload, breakingPayload] = await Promise.all([
      getCategory('world', { force }),
      breakingService
        ? breakingService.getBreaking({ force }).catch(() => ({ items: [] }))
        : Promise.resolve({ items: [] }),
    ]);

    return {
      ...sortForLang(feedPayload, lang),
      breaking: Array.isArray(breakingPayload?.items) ? breakingPayload.items : [],
    };
  }

  async function getTechNews({ force = false, lang = 'tr' } = {}) {
    return sortForLang(await getCategory('tech', { force }), lang);
  }

  return { getWorldNews, getTechNews };
}

import { TIMINGS, URLS, USER_AGENT } from '../config.js';

const NAMED_ENTITIES = new Map([
  ['amp', '&'],
  ['lt', '<'],
  ['gt', '>'],
  ['quot', '"'],
  ['apos', "'"],
  ['nbsp', ' '],
]);

export function decodeHtmlEntities(input) {
  if (typeof input !== 'string') return '';
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : _;
    })
    .replace(/&#([0-9]+);/g, (_, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : _;
    })
    .replace(/&([a-zA-Z]+);/g, (full, name) => NAMED_ENTITIES.get(name.toLowerCase()) ?? full)
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractFirstTag(block, tagName) {
  const re = new RegExp(`<${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tagName}>`, 'i');
  const match = block.match(re);
  return match ? decodeHtmlEntities(match[1]) : '';
}

function extractAllTags(block, tagName) {
  const re = new RegExp(`<${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tagName}>`, 'gi');
  const values = [];
  let match;
  while ((match = re.exec(block)) !== null) {
    const val = decodeHtmlEntities(match[1]);
    if (val) values.push(val);
  }
  return values;
}

export function parseRssItems(xml, sourceLabel) {
  if (typeof xml !== 'string' || !xml.includes('<item')) {
    return [];
  }

  const items = [];
  const itemRe = /<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi;
  let match;
  while ((match = itemRe.exec(xml)) !== null) {
    const block = match[1];
    const title = extractFirstTag(block, 'title');
    if (!title) continue;
    const description = extractFirstTag(block, 'description');
    const link = extractFirstTag(block, 'link');
    const guid = extractFirstTag(block, 'guid');
    const pubDate = extractFirstTag(block, 'pubDate');
    const categories = extractAllTags(block, 'category');

    items.push({
      title,
      description,
      link,
      guid,
      pubDate,
      categories,
      source: sourceLabel,
    });
  }
  return items;
}

const BREAKING_CATEGORY_RE = /^breaking(?:\s+news)?$/i;
const BREAKING_TITLE_PREFIX_RE =
  /^\s*(?:\[\s*breaking(?:\s+news)?\s*\]\s*[:\-–—|]?\s+|breaking(?:\s+news)?\s*(?:[:|]|\s+[-–—]\s+)\s*)/i;
const BREAKING_DESC_PREFIX_RE =
  /^\s*(?:\[\s*breaking(?:\s+news)?\s*\]\s*[:\-–—|]?\s+|breaking(?:\s+news)?\s*[:\-–—|]\s*)/i;

export function isExplicitBreakingItem(item) {
  if (!item || typeof item !== 'object') return false;

  if (Array.isArray(item.categories)) {
    for (const cat of item.categories) {
      if (typeof cat === 'string' && BREAKING_CATEGORY_RE.test(cat.trim())) {
        return true;
      }
    }
  }

  if (typeof item.title === 'string' && BREAKING_TITLE_PREFIX_RE.test(item.title)) {
    return true;
  }

  if (typeof item.description === 'string' && BREAKING_DESC_PREFIX_RE.test(item.description)) {
    return true;
  }

  return false;
}

export function stripBreakingPrefix(title) {
  if (typeof title !== 'string') return '';
  const stripped = title.replace(BREAKING_TITLE_PREFIX_RE, '').trim();
  return stripped || title.trim();
}

export function canonicalItemId(item) {
  const rawUrl = (item?.link || item?.guid || '').trim();
  if (rawUrl) {
    try {
      const parsed = new URL(rawUrl);
      parsed.search = '';
      parsed.hash = '';
      return parsed.toString().toLowerCase();
    } catch {
      const cleaned = rawUrl.split('?')[0].split('#')[0].trim().toLowerCase();
      if (cleaned) return cleaned;
    }
  }

  return stripBreakingPrefix(item?.title || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export function selectActiveBreakingItems(
  allItems,
  nowMs = Date.now(),
  { maxAgeMs = TIMINGS.breakingMaxAgeMs, futureSkewMs = TIMINGS.breakingFutureSkewMs } = {}
) {
  const byId = new Map();

  for (const item of allItems) {
    if (!isExplicitBreakingItem(item)) continue;

    const pubTimeMs = Date.parse(item.pubDate || '');
    if (!Number.isFinite(pubTimeMs)) continue;

    const ageMs = nowMs - pubTimeMs;
    if (ageMs < -futureSkewMs || ageMs > maxAgeMs) continue;

    const id = canonicalItemId(item);
    if (!id) continue;

    const cleanTitle = stripBreakingPrefix(item.title);
    const existing = byId.get(id);
    if (existing) {
      const sources = new Set(existing.sources);
      if (item.source) sources.add(item.source);
      existing.sources = [...sources].sort();
      existing.sourceLabel = existing.sources.join(' • ');
      if (pubTimeMs > existing.pubTimeMs) {
        existing.pubTimeMs = pubTimeMs;
        existing.publishedAt = new Date(pubTimeMs).toISOString();
      }
      continue;
    }

    const sources = item.source ? [item.source] : [];
    byId.set(id, {
      id,
      title: cleanTitle,
      originalTitle: item.title,
      link: item.link || null,
      publishedAt: new Date(pubTimeMs).toISOString(),
      pubTimeMs,
      sources,
      sourceLabel: sources.join(' • ') || 'BBC News',
    });
  }

  return [...byId.values()]
    .sort((a, b) => b.pubTimeMs - a.pubTimeMs)
    .map(({ pubTimeMs, ...rest }) => rest);
}

async function fetchText(url, fetchImpl, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8',
      },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

export function createBreakingService(options = {}) {
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const nowFn = options.nowFn || (() => Date.now());
  const refreshMs = options.refreshMs ?? TIMINGS.breakingRefreshMs;
  const timeoutMs = options.timeoutMs ?? TIMINGS.fetchTimeoutMs;
  const maxAgeMs = options.maxAgeMs ?? TIMINGS.breakingMaxAgeMs;
  const displayDurationMs = options.displayDurationMs ?? TIMINGS.breakingDisplayDurationMs;
  const ukUrl = options.ukUrl || URLS.bbcUkRss;
  const worldUrl = options.worldUrl || URLS.bbcWorldRss;

  let lastResponse = null;
  let lastAttemptMs = 0;
  let inFlight = null;

  async function refresh() {
    const nowMs = nowFn();
    const checkedAt = new Date(nowMs).toISOString();
    lastAttemptMs = nowMs;

    const [ukRes, worldRes] = await Promise.allSettled([
      fetchText(ukUrl, fetchImpl, timeoutMs),
      fetchText(worldUrl, fetchImpl, timeoutMs),
    ]);

    const items = [];
    const sources = {
      uk: { ok: false, error: null },
      world: { ok: false, error: null },
    };

    if (ukRes.status === 'fulfilled') {
      const parsed = parseRssItems(ukRes.value, 'BBC UK');
      items.push(...parsed);
      sources.uk = { ok: true, count: parsed.length, error: null };
    } else {
      sources.uk = { ok: false, count: 0, error: ukRes.reason?.message || 'bağlantı hatası' };
    }

    if (worldRes.status === 'fulfilled') {
      const parsed = parseRssItems(worldRes.value, 'BBC World');
      items.push(...parsed);
      sources.world = { ok: true, count: parsed.length, error: null };
    } else {
      sources.world = {
        ok: false,
        count: 0,
        error: worldRes.reason?.message || 'bağlantı hatası',
      };
    }

    const bothOk = sources.uk.ok && sources.world.ok;
    const anyOk = sources.uk.ok || sources.world.ok;
    const status = bothOk ? 'ok' : anyOk ? 'degraded' : 'offline';

    const activeItems = selectActiveBreakingItems(items, nowMs, { maxAgeMs });

    lastResponse = {
      status,
      offline: !anyOk,
      checkedAt,
      maxAgeMinutes: Math.round(maxAgeMs / 60_000),
      displayDurationMs,
      sources,
      items: activeItems,
    };
    return lastResponse;
  }

  async function getBreaking({ force = false } = {}) {
    const age = nowFn() - lastAttemptMs;
    if (!force && lastResponse && age < refreshMs) {
      return lastResponse;
    }
    if (!inFlight) {
      inFlight = refresh().finally(() => {
        inFlight = null;
      });
    }
    return inFlight;
  }

  return { getBreaking };
}

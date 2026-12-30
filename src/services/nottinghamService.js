import crypto from 'node:crypto';
import { NOTTINGHAM_FEEDS, TIMINGS, URLS, USER_AGENT } from '../config.js';
import { canonicalUrlKey, parseFeedEntries, sanitizeHttpUrl, sanitizePlainText } from './feedParser.js';

const TRAFFIC_RE =
  /\b(traffic|road|roads|roadwork|roadworks|closure|closed|diversion|divert|crash|collision|accident|incident|congestion|delay|delays|queue|m1|a52|a453|a46|a60|a610|bus|buses|nct|tram|net tram|rail|train|highway|lane|roundabout|bridge)\b/i;

const EVENTS_RE =
  /\b(event|events|festival|market|concert|gig|exhibition|theatre|theater|show|fair|goose fair|what's on|christmas|new year|music|comedy|museum|gallery|family|workshop|tour|celebration|marathon)\b/i;

export function classifyNottinghamItem(item) {
  const combined = [
    item?.title || '',
    item?.description || '',
    ...(Array.isArray(item?.categories) ? item.categories : []),
  ].join(' ');
  if (TRAFFIC_RE.test(combined)) return 'traffic';
  if (EVENTS_RE.test(combined)) return 'events';
  return 'local';
}

export function parseNctServiceUpdates(html, sourceUrl = URLS.nctServiceUpdates) {
  if (typeof html !== 'string' || !html) return [];
  const items = [];
  const anchorRe = /<a\b[^>]*href=["']([^"']*service-updates[^"']*|[^"']*diversion[^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi;
  const seen = new Set();
  let match;
  while ((match = anchorRe.exec(html)) !== null && items.length < 8) {
    const rawHref = match[1];
    const title = sanitizePlainText(match[2], 140);
    if (!title || title.length < 12) continue;
    if (/^(service updates|more|read more|view all|find out more|see all)$/i.test(title)) continue;
    let absUrl = rawHref;
    try {
      absUrl = new URL(rawHref, sourceUrl).toString();
    } catch {
      continue;
    }
    const safeUrl = sanitizeHttpUrl(absUrl);
    if (!safeUrl || seen.has(safeUrl)) continue;
    seen.add(safeUrl);
    items.push({
      title,
      description: 'NCT Nottingham otobüs hattı güncel servis veya güzergâh duyurusu.',
      url: safeUrl,
      publishedAt: null,
      pubTimeMs: null,
      source: 'NCT Buses',
      lang: 'en',
      category: 'traffic',
      categories: ['traffic', 'bus'],
    });
  }
  return items;
}

export function parseVisitNottinghamEvents(html, sourceUrl = URLS.visitNottinghamEvents) {
  if (typeof html !== 'string' || !html) return [];
  const items = [];
  const anchorRe = /<a\b[^>]*href=["'](\/whats-on\/[a-z0-9][^"'#?]+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  const seen = new Set();
  let match;
  while ((match = anchorRe.exec(html)) !== null && items.length < 10) {
    const rawHref = match[1];
    const title = sanitizePlainText(match[2], 130);
    if (!title || title.length < 8) continue;
    if (/^(what's on|read more|more info|view event|see more|events)$/i.test(title)) continue;
    let absUrl = rawHref;
    try {
      absUrl = new URL(rawHref, sourceUrl).toString();
    } catch {
      continue;
    }
    const safeUrl = sanitizeHttpUrl(absUrl);
    if (!safeUrl || seen.has(safeUrl)) continue;
    seen.add(safeUrl);
    items.push({
      title,
      description: 'Visit Nottinghamshire etkinlik takviminde listelenen yerel etkinlik.',
      url: safeUrl,
      publishedAt: null,
      pubTimeMs: null,
      source: 'Visit Nottinghamshire',
      lang: 'en',
      category: 'events',
      categories: ['events'],
    });
  }
  return items;
}

function makeId(key) {
  return crypto.createHash('sha1').update(key).digest('hex').slice(0, 14);
}

export function dedupeNottinghamItems(entries, limit = 30) {
  const seenUrls = new Set();
  const seenTitles = new Set();
  const out = [];

  const sorted = [...entries].sort((a, b) => {
    const ta = a.pubTimeMs || 0;
    const tb = b.pubTimeMs || 0;
    if (ta !== tb) return tb - ta;
    return 0;
  });

  for (const entry of sorted) {
    if (!entry?.title) continue;
    const urlKey = canonicalUrlKey(entry.url);
    const titleKey = entry.title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    if ((urlKey && seenUrls.has(urlKey)) || (titleKey && seenTitles.has(titleKey))) {
      continue;
    }
    if (urlKey) seenUrls.add(urlKey);
    if (titleKey) seenTitles.add(titleKey);

    const category = entry.category || classifyNottinghamItem(entry);
    out.push({
      id: makeId(urlKey || titleKey || `${entry.source}:${entry.title}`),
      title: entry.title,
      description: entry.description || '',
      url: entry.url || null,
      imageUrl: entry.imageUrl || null,
      source: entry.source || 'Nottingham',
      publishedAt: entry.publishedAt || null,
      category,
    });
    if (out.length >= limit) break;
  }
  return out;
}

async function fetchText(url, fetchImpl, timeoutMs, accept) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': USER_AGENT,
        Accept: accept || '*/*',
      },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

export function createNottinghamService(options = {}) {
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const nowFn = options.nowFn || (() => Date.now());
  const refreshMs = options.refreshMs ?? TIMINGS.nottinghamRefreshMs;
  const timeoutMs = options.timeoutMs ?? TIMINGS.fetchTimeoutMs;
  const rssFeeds = options.rssFeeds || NOTTINGHAM_FEEDS;
  const nctUrl = options.nctUrl || URLS.nctServiceUpdates;
  const visitUrl = options.visitUrl || URLS.visitNottinghamEvents;

  let lastGood = null;
  let lastAttemptMs = 0;
  let inFlight = null;

  async function refresh() {
    const nowMs = nowFn();
    const attemptIso = new Date(nowMs).toISOString();
    lastAttemptMs = nowMs;

    const tasks = [
      ...rssFeeds.map((f) => fetchText(f.url, fetchImpl, timeoutMs, 'application/rss+xml, text/xml')),
      fetchText(nctUrl, fetchImpl, 7000, 'text/html'),
      fetchText(visitUrl, fetchImpl, 7000, 'text/html'),
    ];
    const results = await Promise.allSettled(tasks);

    const entries = [];
    const sources = [];
    let okCount = 0;

    for (let i = 0; i < rssFeeds.length; i++) {
      const f = rssFeeds[i];
      const r = results[i];
      if (r.status === 'fulfilled') {
        const parsed = parseFeedEntries(r.value, f).slice(0, 12);
        entries.push(...parsed);
        okCount++;
        sources.push({ id: f.id, name: f.name, ok: true, count: parsed.length });
      } else {
        sources.push({ id: f.id, name: f.name, ok: false, count: 0, error: r.reason?.message || 'hata' });
      }
    }

    const nctRes = results[rssFeeds.length];
    if (nctRes.status === 'fulfilled') {
      const parsed = parseNctServiceUpdates(nctRes.value, nctUrl);
      entries.push(...parsed);
      okCount++;
      sources.push({ id: 'nct', name: 'NCT Buses', ok: true, count: parsed.length });
    } else {
      sources.push({ id: 'nct', name: 'NCT Buses', ok: false, count: 0, error: nctRes.reason?.message || 'hata' });
    }

    const visitRes = results[rssFeeds.length + 1];
    if (visitRes.status === 'fulfilled') {
      const parsed = parseVisitNottinghamEvents(visitRes.value, visitUrl);
      entries.push(...parsed);
      okCount++;
      sources.push({ id: 'visit-nottingham', name: 'Visit Nottinghamshire', ok: true, count: parsed.length });
    } else {
      sources.push({
        id: 'visit-nottingham',
        name: 'Visit Nottinghamshire',
        ok: false,
        count: 0,
        error: visitRes.reason?.message || 'hata',
      });
    }

    const items = dedupeNottinghamItems(entries, 32);
    const counts = { traffic: 0, events: 0, local: 0 };
    for (const item of items) {
      counts[item.category] = (counts[item.category] || 0) + 1;
    }

    if (okCount > 0 && items.length > 0) {
      const status = okCount === tasks.length ? 'ok' : 'partial';
      lastGood = {
        status,
        offline: false,
        fetchedAt: attemptIso,
        lastAttemptAt: attemptIso,
        counts,
        sources,
        items,
      };
      return lastGood;
    }

    if (lastGood) {
      return {
        ...lastGood,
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
      counts,
      sources,
      items: [],
    };
  }

  async function getNottingham({ force = false } = {}) {
    const age = nowFn() - lastAttemptMs;
    if (!force && lastGood && lastAttemptMs > 0 && age < refreshMs) {
      return lastGood;
    }
    if (!inFlight) {
      inFlight = refresh().finally(() => {
        inFlight = null;
      });
    }
    return inFlight;
  }

  return { getNottingham };
}

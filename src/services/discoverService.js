import { NOTTINGHAM, TIMINGS, URLS, USER_AGENT } from '../config.js';
import { FACTS, getLocalizedFacts } from '../data/facts.js';
import { INVENTIONS, localizeInvention } from '../data/inventions.js';
import { sanitizeHttpUrl, sanitizePlainText } from './feedParser.js';

const WIKI_EN_ON_THIS_DAY_BASE = 'https://en.wikipedia.org/api/rest_v1/feed/onthisday/events';

function getLondonMonthDay(nowMs) {
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: NOTTINGHAM.timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const parts = formatter.formatToParts(new Date(nowMs));
  const map = {};
  for (const p of parts) map[p.type] = p.value;
  return {
    year: Number(map.year),
    month: map.month,
    day: map.day,
  };
}

export function selectDailyInvention(nowMs = Date.now(), list = INVENTIONS) {
  if (!Array.isArray(list) || list.length === 0) return null;
  const { year, month, day } = getLondonMonthDay(nowMs);
  const start = Date.UTC(year, 0, 1);
  const current = Date.UTC(year, Number(month) - 1, Number(day));
  const dayOfYear = Math.floor((current - start) / 86_400_000);
  const index = Math.abs(dayOfYear) % list.length;
  return list[index];
}

export function parseWikiOnThisDay(json, maxItems = 12) {
  const events = json?.events;
  if (!Array.isArray(events)) return [];

  const out = [];
  for (const ev of events) {
    const year = typeof ev?.year === 'number' && Number.isFinite(ev.year) ? ev.year : null;
    const text = sanitizePlainText(ev?.text || '', 220);
    if (!text) continue;
    const page = Array.isArray(ev?.pages) ? ev.pages[0] : null;
    const url = sanitizeHttpUrl(page?.content_urls?.desktop?.page || page?.content_urls?.mobile?.page);
    const title = sanitizePlainText(page?.titles?.normalized || page?.title || '', 80);

    out.push({
      year,
      text,
      title: title || null,
      url,
    });
  }

  out.sort((a, b) => (b.year || 0) - (a.year || 0));
  return out.slice(0, maxItems);
}

export function createDiscoverService(options = {}) {
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const nowFn = options.nowFn || (() => Date.now());
  const refreshMs = options.refreshMs ?? TIMINGS.discoverRefreshMs;
  const wikiBaseTr = options.wikiBase || URLS.wikiTrOnThisDayBase;
  const wikiBaseEn = options.wikiBaseEn || WIKI_EN_ON_THIS_DAY_BASE;
  const customFacts = options.facts || null;
  const inventions = options.inventions || INVENTIONS;

  const stateByLang = {
    tr: { cached: null, lastAttemptMs: 0, cachedDayKey: '', inFlight: null },
    en: { cached: null, lastAttemptMs: 0, cachedDayKey: '', inFlight: null },
  };

  async function refresh(lang) {
    const slot = stateByLang[lang];
    const nowMs = nowFn();
    const attemptIso = new Date(nowMs).toISOString();
    const { month, day } = getLondonMonthDay(nowMs);
    const dayKey = `${month}-${day}`;
    slot.lastAttemptMs = nowMs;

    const rawInvention = selectDailyInvention(nowMs, inventions);
    const invention = localizeInvention(rawInvention, lang);
    const facts = customFacts || (lang === 'en' ? getLocalizedFacts('en') : FACTS);
    const wikiBase = lang === 'en' ? wikiBaseEn : wikiBaseTr;

    let events = [];
    let wikiStatus = 'offline';
    let wikiError = null;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const url = `${wikiBase}/${month}/${day}`;
      const res = await fetchImpl(url, {
        signal: controller.signal,
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'application/json',
        },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      events = parseWikiOnThisDay(json, 12);
      wikiStatus = events.length > 0 ? 'ok' : 'empty';
    } catch (err) {
      if (slot.cached && slot.cached.dayKey === dayKey && slot.cached.onThisDay.length > 0) {
        events = slot.cached.onThisDay;
        wikiStatus = 'stale';
      }
      wikiError = err?.message || (lang === 'en' ? 'Wikipedia EN unreachable' : 'Wikipedia TR erişilemedi');
    } finally {
      clearTimeout(timer);
    }

    slot.cachedDayKey = dayKey;
    slot.cached = {
      status: wikiStatus === 'ok' ? 'ok' : wikiStatus === 'stale' ? 'stale' : 'partial',
      lang,
      dayKey,
      dateLabel: `${Number(day)}/${month}`,
      fetchedAt: attemptIso,
      invention,
      onThisDayStatus: wikiStatus,
      onThisDayError: wikiError,
      onThisDaySource: lang === 'en' ? 'Wikipedia (EN)' : 'Wikipedia Türkçe',
      onThisDay: events,
      facts,
    };
    return slot.cached;
  }

  async function getDiscover({ force = false, lang = 'tr' } = {}) {
    const safeLang = lang === 'en' ? 'en' : 'tr';
    const slot = stateByLang[safeLang];
    const nowMs = nowFn();
    const { month, day } = getLondonMonthDay(nowMs);
    const dayKey = `${month}-${day}`;
    if (!force && slot.cached && slot.cachedDayKey === dayKey && nowMs - slot.lastAttemptMs < refreshMs) {
      return slot.cached;
    }
    if (!slot.inFlight) {
      slot.inFlight = refresh(safeLang).finally(() => {
        slot.inFlight = null;
      });
    }
    return slot.inFlight;
  }

  return { getDiscover };
}

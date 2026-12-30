import { MARKET_CATALOG, MARKET_SYMBOLS, TIMINGS, URLS, USER_AGENT } from '../config.js';

const TROY_OUNCE_GRAMS = 31.1034768;

function finiteOrNull(v) {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

export function parseYahooQuote(symbolDef, json) {
  const result = json?.chart?.result?.[0];
  const meta = result?.meta;
  if (!meta || typeof meta !== 'object') {
    throw new Error(`${symbolDef.label} için meta verisi eksik`);
  }

  const price = finiteOrNull(meta.regularMarketPrice);
  const previousClose =
    finiteOrNull(meta.chartPreviousClose) ?? finiteOrNull(meta.previousClose);

  let change = null;
  let changePercent = null;
  if (price !== null && previousClose !== null && previousClose !== 0) {
    change = price - previousClose;
    changePercent = (change / previousClose) * 100;
  }

  const rawCloses = result?.indicators?.quote?.[0]?.close;
  const sparkline = [];
  if (Array.isArray(rawCloses)) {
    const clean = rawCloses.filter((n) => typeof n === 'number' && Number.isFinite(n));
    const step = clean.length > 24 ? clean.length / 24 : 1;
    for (let i = 0; i < clean.length && sparkline.length < 24; i += step) {
      sparkline.push(Number(clean[Math.floor(i)].toFixed(symbolDef.decimals + 1)));
    }
    if (clean.length > 0 && sparkline[sparkline.length - 1] !== undefined) {
      const last = Number(clean[clean.length - 1].toFixed(symbolDef.decimals + 1));
      if (sparkline[sparkline.length - 1] !== last) sparkline[sparkline.length - 1] = last;
    }
  }

  const marketTimeMs =
    typeof meta.regularMarketTime === 'number' && Number.isFinite(meta.regularMarketTime)
      ? meta.regularMarketTime * 1000
      : null;

  return {
    id: symbolDef.id,
    symbol: symbolDef.symbol,
    label: symbolDef.label,
    kind: symbolDef.kind,
    unit: symbolDef.unit,
    decimals: symbolDef.decimals,
    currency: typeof meta.currency === 'string' ? meta.currency : null,
    price,
    previousClose,
    change,
    changePercent,
    marketTime: marketTimeMs ? new Date(marketTimeMs).toISOString() : null,
    sparkline,
    secondary: null,
  };
}

export function attachGramGoldEstimate(items) {
  const gold = items.find((i) => i.id === 'gold');
  const usdTry = items.find((i) => i.id === 'usdtry');
  if (!gold || !usdTry || gold.price === null || usdTry.price === null) {
    return items;
  }
  const gramTry = (gold.price * usdTry.price) / TROY_OUNCE_GRAMS;
  if (!Number.isFinite(gramTry) || gramTry <= 0) return items;
  gold.secondary = {
    label: 'Yaklaşık gram altın',
    value: Number(gramTry.toFixed(0)),
    unit: '₺',
  };
  return items;
}

async function fetchJson(url, fetchImpl, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; NottinghamLive/2.0)',
        Accept: 'application/json',
      },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

const RANGE_TO_INTERVAL = new Map([
  ['1d', '15m'],
  ['5d', '1h'],
  ['1mo', '1d'],
]);

export function createMarketsService(options = {}) {
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const nowFn = options.nowFn || (() => Date.now());
  const refreshMs = options.refreshMs ?? TIMINGS.marketsRefreshMs;
  const timeoutMs = options.timeoutMs ?? 9000;
  const defaultSymbols = options.symbols || MARKET_SYMBOLS;
  const catalog = new Map((options.catalog || MARKET_CATALOG).map((s) => [s.id, s]));
  const chartBase = options.chartBase || URLS.yahooChartBase;

  const caches = new Map();

  function resolveRequestedSymbols(ids) {
    if (!Array.isArray(ids) || ids.length === 0) return defaultSymbols;
    const picked = [];
    for (const raw of ids) {
      const id = String(raw || '').trim().toLowerCase();
      if (catalog.has(id) && !picked.some((p) => p.id === id)) {
        picked.push(catalog.get(id));
      }
      if (picked.length >= 16) break;
    }
    return picked.length > 0 ? picked : defaultSymbols;
  }

  async function refreshKey(cacheKey, symbols, range) {
    const nowMs = nowFn();
    const attemptIso = new Date(nowMs).toISOString();
    const interval = RANGE_TO_INTERVAL.get(range) || '15m';
    const entry = caches.get(cacheKey) || { lastGood: null, lastAttemptMs: 0, inFlight: null };
    entry.lastAttemptMs = nowMs;
    caches.set(cacheKey, entry);

    const results = await Promise.allSettled(
      symbols.map((def) => {
        const url = `${chartBase}/${encodeURIComponent(def.symbol)}?range=${range}&interval=${interval}`;
        return fetchJson(url, fetchImpl, timeoutMs);
      })
    );

    const items = [];
    const errors = [];
    for (let i = 0; i < symbols.length; i++) {
      const def = symbols[i];
      const res = results[i];
      if (res.status === 'fulfilled') {
        try {
          items.push(parseYahooQuote(def, res.value));
        } catch (err) {
          errors.push(`${def.label}: ${err.message}`);
        }
      } else {
        errors.push(`${def.label}: ${res.reason?.message || 'bağlantı hatası'}`);
      }
    }

    if (items.length > 0) {
      attachGramGoldEstimate(items);
      const status = items.length === symbols.length ? 'ok' : 'partial';
      const payload = {
        status,
        offline: false,
        source: 'Yahoo Finance',
        range,
        availableInstruments: [...catalog.values()].map((s) => ({ id: s.id, label: s.label, kind: s.kind, unit: s.unit })),
        fetchedAt: attemptIso,
        lastAttemptAt: attemptIso,
        error: errors.length > 0 ? errors.join('; ') : null,
        items,
      };
      entry.lastGood = payload;
      return payload;
    }

    if (entry.lastGood) {
      return {
        ...entry.lastGood,
        status: 'stale',
        offline: true,
        lastAttemptAt: attemptIso,
        error: errors.join('; ') || 'Piyasa verisi güncellenemedi',
      };
    }

    return {
      status: 'offline',
      offline: true,
      source: 'Yahoo Finance',
      range,
      availableInstruments: [...catalog.values()].map((s) => ({ id: s.id, label: s.label, kind: s.kind, unit: s.unit })),
      fetchedAt: null,
      lastAttemptAt: attemptIso,
      error: errors.join('; ') || 'Piyasa verisi alınamadı',
      items: [],
    };
  }

  async function getMarkets({ force = false, symbols: requestedIds = null, range: rawRange = '1d' } = {}) {
    const range = RANGE_TO_INTERVAL.has(rawRange) ? rawRange : '1d';
    const symbols = resolveRequestedSymbols(requestedIds);
    const cacheKey = `${range}:${symbols.map((s) => s.id).join(',')}`;
    const entry = caches.get(cacheKey);
    const age = entry ? nowFn() - entry.lastAttemptMs : Infinity;
    if (!force && entry?.lastGood && age < refreshMs) {
      return entry.lastGood;
    }
    if (entry?.inFlight) return entry.inFlight;
    if (caches.size >= 12) {
      const oldest = caches.keys().next().value;
      caches.delete(oldest);
    }
    const promise = refreshKey(cacheKey, symbols, range).finally(() => {
      const cur = caches.get(cacheKey);
      if (cur) cur.inFlight = null;
    });
    const cur = caches.get(cacheKey) || { lastGood: null, lastAttemptMs: nowFn(), inFlight: null };
    cur.inFlight = promise;
    caches.set(cacheKey, cur);
    return promise;
  }

  return { getMarkets };
}

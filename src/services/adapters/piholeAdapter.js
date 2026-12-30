import { USER_AGENT } from '../../config.js';
import { isPrivateHttpUrl } from './bambuAdapter.js';

function numOrNull(v) {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

// Yalnızca toplu günlük sayıları çıkarır; alan adı ve istemci geçmişini ASLA almaz.
export function parsePiholeSummary(json, fetchedAtIso = new Date().toISOString()) {
  if (!json || typeof json !== 'object') {
    throw new Error('Pi-hole özet yanıtı geçersiz');
  }

  const queriesObj = json.queries && typeof json.queries === 'object' ? json.queries : null;
  const totalQueries = numOrNull(queriesObj ? queriesObj.total : (json.totalQueries ?? json.total ?? json.dns_queries_today));
  const blockedQueries = numOrNull(queriesObj ? queriesObj.blocked : (json.blockedQueries ?? json.blocked ?? json.ads_blocked_today));
  let percentBlocked = numOrNull(
    queriesObj ? queriesObj.percent_blocked : (json.percentBlocked ?? json.percent_blocked ?? json.ads_percentage_today)
  );

  if (percentBlocked === null && totalQueries !== null && totalQueries > 0 && blockedQueries !== null) {
    percentBlocked = (blockedQueries / totalQueries) * 100;
  }

  if (totalQueries === null && blockedQueries === null && percentBlocked === null) {
    throw new Error('Pi-hole toplu sorgu alanları eksik');
  }

  const statusVal = typeof json.status === 'string' ? json.status.toLowerCase() : null;
  const blockingEnabled = statusVal === 'enabled' ? true : statusVal === 'disabled' ? false : null;

  return {
    totalQueries: totalQueries !== null ? Math.max(0, Math.round(totalQueries)) : null,
    blockedQueries: blockedQueries !== null ? Math.max(0, Math.round(blockedQueries)) : null,
    percentBlocked: percentBlocked !== null ? Number(percentBlocked.toFixed(1)) : null,
    blockingEnabled,
    fetchedAt: fetchedAtIso,
  };
}

export function createPiholeAdapter(options = {}) {
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const nowFn = options.nowFn || (() => Date.now());
  const refreshMs = options.refreshMs ?? 60_000;

  const rawApiUrl = (options.apiUrl ?? process.env.PIHOLE_API_URL ?? 'http://127.0.0.1/api').trim().replace(/\/+$/, '');
  const apiUrl = isPrivateHttpUrl(rawApiUrl);
  const appPassword = (options.appPassword ?? process.env.PIHOLE_APP_PASSWORD ?? '').trim();

  const rawSummaryUrl = (options.summaryUrl ?? process.env.PIHOLE_SUMMARY_URL ?? '').trim();
  const summaryUrl = isPrivateHttpUrl(rawSummaryUrl);
  const summaryToken = (options.summaryToken ?? process.env.PIHOLE_SUMMARY_TOKEN ?? '').trim();

  const hasBridge = Boolean(rawSummaryUrl);
  const hasV6Auth = Boolean(appPassword);

  let sessionSid = null; // Yalnızca bellekte tutulur; asla loglanmaz veya yazılmaz.
  let cachedSummary = null;
  let lastFetchMs = 0;
  let lastError = null;

  async function authenticateV6() {
    if (!apiUrl) throw new Error('PIHOLE_API_URL yalnızca özel/loopback adres olabilir');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    try {
      const res = await fetchImpl(`${apiUrl}/auth`, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'User-Agent': USER_AGENT,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ password: appPassword }),
      });
      if (!res.ok) throw new Error(`Auth HTTP ${res.status}`);
      const json = await res.json();
      const sid = json?.session?.sid;
      if (typeof sid !== 'string' || !sid) throw new Error('Pi-hole oturum kimliği alınamadı');
      sessionSid = sid;
      return sid;
    } finally {
      clearTimeout(timer);
    }
  }

  async function fetchV6SummaryOnce(sid) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    try {
      return await fetchImpl(`${apiUrl}/stats/summary`, {
        method: 'GET',
        signal: controller.signal,
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'application/json',
          'X-FTL-SID': sid,
        },
      });
    } finally {
      clearTimeout(timer);
    }
  }

  async function fetchV6Summary() {
    if (!sessionSid) await authenticateV6();
    let res = await fetchV6SummaryOnce(sessionSid);
    if (res.status === 401) {
      sessionSid = null;
      await authenticateV6();
      res = await fetchV6SummaryOnce(sessionSid);
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  }

  async function fetchBridgeSummary() {
    if (!summaryUrl) throw new Error('PIHOLE_SUMMARY_URL yalnızca özel/loopback adres olabilir');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    try {
      const headers = { 'User-Agent': USER_AGENT, Accept: 'application/json' };
      if (summaryToken) headers.Authorization = `Bearer ${summaryToken}`;
      const res = await fetchImpl(summaryUrl, { method: 'GET', signal: controller.signal, headers });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  }

  async function getAggregateSummary({ force = false } = {}) {
    if (!hasBridge && !hasV6Auth) {
      return {
        adapterState: 'ready_unconfigured',
        summary: null,
        error: null,
        requiredConfig: ['PIHOLE_APP_PASSWORD'],
        altConfig: ['PIHOLE_SUMMARY_URL'],
      };
    }

    const nowMs = nowFn();
    if (!force && cachedSummary && nowMs - lastFetchMs < refreshMs) {
      return { adapterState: 'live', summary: cachedSummary, error: null };
    }

    lastFetchMs = nowMs;
    try {
      const rawJson = hasBridge ? await fetchBridgeSummary() : await fetchV6Summary();
      cachedSummary = parsePiholeSummary(rawJson, new Date(nowMs).toISOString());
      lastError = null;
      return { adapterState: 'live', summary: cachedSummary, error: null };
    } catch (err) {
      lastError = err?.message || 'Pi-hole özet verisi alınamadı';
      return {
        adapterState: cachedSummary ? 'stale' : 'error',
        summary: cachedSummary,
        error: lastError,
      };
    }
  }

  async function close() {
    if (!sessionSid || !apiUrl) return;
    const sid = sessionSid;
    sessionSid = null;
    try {
      await fetchImpl(`${apiUrl}/auth`, {
        method: 'DELETE',
        headers: { 'X-FTL-SID': sid, 'User-Agent': USER_AGENT },
      });
    } catch {
      // Kapatma sırasında hata sessizce yoksayılır
    }
  }

  return { getAggregateSummary, close };
}

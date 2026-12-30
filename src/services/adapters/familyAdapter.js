import crypto from 'node:crypto';
import { USER_AGENT } from '../../config.js';
import { sanitizePlainText } from '../feedParser.js';
import { isPrivateHttpUrl } from './bambuAdapter.js';

function timingSafeMatch(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function canServePersonalData(reqMeta = {}, options = {}) {
  const familyViewToken = (options.familyViewToken ?? process.env.FAMILY_VIEW_TOKEN ?? '').trim();
  const trustTailscaleHttps = (options.trustTailscaleHttps ?? process.env.TRUST_TAILSCALE_HTTPS) === '1';

  // Doğrudan yerel loopback erişimi (aynı sunucudan güvenli okuma/test)
  if (reqMeta.isLoopback === true && !reqMeta.viaUntrustedProxy) return true;

  // Güvenli Tailscale HTTPS vekil arkasından gelen yetkili istek
  if (trustTailscaleHttps && reqMeta.isTailscaleHttps === true && reqMeta.isLoopback === true) return true;

  // İstemci tarafından sağlanan yetkili aile anahtarı
  if (familyViewToken && timingSafeMatch(reqMeta.familyKeyHeader || '', familyViewToken)) return true;

  // Korumasız düz-HTTP LAN (192.168.x.x) isteklerinde kişisel aile verisi ASLA dönülmez
  return false;
}

function parseIcsDate(rawValue) {
  if (typeof rawValue !== 'string') return null;
  const val = rawValue.trim();
  // YYYYMMDD (tüm gün)
  const dateOnly = val.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (dateOnly) {
    return {
      iso: new Date(Date.UTC(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]))).toISOString(),
      allDay: true,
    };
  }
  // YYYYMMDDTHHMMSS(Z?)
  const dt = val.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z)?$/);
  if (dt) {
    const [, y, m, d, hh, mm, ss, z] = dt;
    const ms = z
      ? Date.UTC(Number(y), Number(m) - 1, Number(d), Number(hh), Number(mm), Number(ss))
      : new Date(Number(y), Number(m) - 1, Number(d), Number(hh), Number(mm), Number(ss)).getTime();
    if (!Number.isFinite(ms)) return null;
    return { iso: new Date(ms).toISOString(), allDay: false };
  }
  return null;
}

export function parseIcsEvents(icsText, nowMs = Date.now(), { daysAhead = 7, maxItems = 12 } = {}) {
  if (typeof icsText !== 'string' || !icsText.includes('BEGIN:VEVENT')) return [];

  // RFC 5545 satır katlama çözümü
  const unfolded = icsText.replace(/\r?\n[ \t]/g, '');
  const blocks = unfolded.split(/BEGIN:VEVENT/i).slice(1);
  const startWindowMs = nowMs - 6 * 3600 * 1000;
  const endWindowMs = nowMs + daysAhead * 86_400_000;

  const events = [];
  for (const rawBlock of blocks) {
    const body = rawBlock.split(/END:VEVENT/i)[0] || '';
    const lines = body.split(/\r?\n/);
    let summary = '';
    let location = '';
    let start = null;
    let end = null;

    for (const line of lines) {
      const idx = line.indexOf(':');
      if (idx === -1) continue;
      const key = line.slice(0, idx).toUpperCase();
      const value = line.slice(idx + 1).replace(/\\n/g, ' ').replace(/\\,/g, ',').replace(/\\;/g, ';').trim();
      if (key === 'SUMMARY' || key.startsWith('SUMMARY;')) summary = sanitizePlainText(value, 120);
      else if (key === 'LOCATION' || key.startsWith('LOCATION;')) location = sanitizePlainText(value, 80);
      else if (key === 'DTSTART' || key.startsWith('DTSTART;')) start = parseIcsDate(value);
      else if (key === 'DTEND' || key.startsWith('DTEND;')) end = parseIcsDate(value);
    }

    if (!summary || !start) continue;
    const startMs = Date.parse(start.iso);
    if (!Number.isFinite(startMs) || startMs < startWindowMs || startMs > endWindowMs) continue;

    events.push({
      title: summary,
      location: location || null,
      startAt: start.iso,
      endAt: end ? end.iso : null,
      allDay: start.allDay,
    });
  }

  events.sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt));
  return events.slice(0, maxItems);
}

export function parseQuekiTasks(json, maxItems = 15) {
  const rawList = Array.isArray(json)
    ? json
    : Array.isArray(json?.tasks)
      ? json.tasks
      : Array.isArray(json?.items)
        ? json.items
        : [];
  const tasks = [];
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const title = sanitizePlainText(String(item.title || item.name || ''), 120);
    if (!title) continue;
    tasks.push({
      id: sanitizePlainText(String(item.id || title), 40),
      title,
      completed: Boolean(item.completed || item.done),
      dueAt: typeof item.dueAt === 'string' ? item.dueAt : typeof item.due_date === 'string' ? item.due_date : null,
      assignee: item.assignee ? sanitizePlainText(String(item.assignee), 40) : null,
    });
  }
  tasks.sort((a, b) => Number(a.completed) - Number(b.completed));
  return tasks.slice(0, maxItems);
}

export function createFamilyAdapter(options = {}) {
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const nowFn = options.nowFn || (() => Date.now());
  const refreshMs = options.refreshMs ?? 2 * 60 * 1000;

  const rawQuekiUrl = (options.quekiUrl ?? process.env.QUEKI_API_URL ?? '').trim();
  const quekiUrl = isPrivateHttpUrl(rawQuekiUrl);
  const quekiToken = (options.quekiToken ?? process.env.QUEKI_API_TOKEN ?? '').trim();

  const rawCalUrl = (options.calendarUrl ?? process.env.FAMILY_CALENDAR_ICS_URL ?? '').trim();
  const calUrl = isPrivateHttpUrl(rawCalUrl);
  const calToken = (options.calendarToken ?? process.env.FAMILY_CALENDAR_TOKEN ?? '').trim();

  const authOpts = {
    familyViewToken: options.familyViewToken ?? process.env.FAMILY_VIEW_TOKEN,
    trustTailscaleHttps: options.trustTailscaleHttps ?? process.env.TRUST_TAILSCALE_HTTPS,
  };

  let quekiCache = { items: [], fetchedAt: 0, error: null };
  let calCache = { items: [], fetchedAt: 0, error: null };

  async function refreshQueki() {
    if (!quekiUrl) return;
    const nowMs = nowFn();
    if (quekiCache.items.length > 0 && nowMs - quekiCache.fetchedAt < refreshMs) return;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const headers = { 'User-Agent': USER_AGENT, Accept: 'application/json' };
      if (quekiToken) headers.Authorization = `Bearer ${quekiToken}`;
      const res = await fetchImpl(quekiUrl, { signal: controller.signal, headers });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      quekiCache = { items: parseQuekiTasks(await res.json()), fetchedAt: nowMs, error: null };
    } catch (err) {
      quekiCache = { ...quekiCache, error: err?.message || 'Queki yanıt vermedi' };
    } finally {
      clearTimeout(timer);
    }
  }

  async function refreshCalendar() {
    if (!calUrl) return;
    const nowMs = nowFn();
    if (calCache.items.length > 0 && nowMs - calCache.fetchedAt < refreshMs) return;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const headers = { 'User-Agent': USER_AGENT, Accept: 'text/calendar, application/json, text/plain' };
      if (calToken) headers.Authorization = `Bearer ${calToken}`;
      const res = await fetchImpl(calUrl, { signal: controller.signal, headers });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      if (contentType.includes('application/json')) {
        const json = await res.json();
        const raw = Array.isArray(json?.events) ? json.events : Array.isArray(json) ? json : [];
        calCache = {
          items: raw.slice(0, 12).map((e) => ({
            title: sanitizePlainText(String(e.title || e.summary || ''), 120),
            location: e.location ? sanitizePlainText(String(e.location), 80) : null,
            startAt: typeof e.startAt === 'string' ? e.startAt : null,
            endAt: typeof e.endAt === 'string' ? e.endAt : null,
            allDay: Boolean(e.allDay),
          })),
          fetchedAt: nowMs,
          error: null,
        };
      } else {
        calCache = { items: parseIcsEvents(await res.text(), nowMs), fetchedAt: nowMs, error: null };
      }
    } catch (err) {
      calCache = { ...calCache, error: err?.message || 'Takvim yanıt vermedi' };
    } finally {
      clearTimeout(timer);
    }
  }

  async function getItems(reqMeta = {}, nextcloudInfo = { up: false, ms: null }) {
    const allowed = canServePersonalData(reqMeta, authOpts);

    // Queki durumu
    let queki;
    if (!rawQuekiUrl) {
      queki = {
        id: 'queki',
        name: 'Queki Görevleri',
        connected: false,
        status: 'unconfigured',
        adapterState: 'ready_unconfigured',
        tasks: [],
        message: 'Salt okunur Queki adaptörü kurulu ve hazır; yetkili yerel API adresi bekleniyor.',
        requiredConfig: ['QUEKI_API_URL'],
        missingStep:
          'sunucu ortamında QUEKI_API_URL (ve gerekirse QUEKI_API_TOKEN) tanımlanmalı.',
      };
    } else if (!allowed) {
      queki = {
        id: 'queki',
        name: 'Queki Görevleri',
        connected: false,
        status: 'auth_required',
        adapterState: 'protected_lan',
        tasks: [],
        message: 'Queki görevleri kişisel veri içerdiği için korumasız düz-HTTP LAN paneline gönderilmez.',
        missingStep: 'Yetkili aile anahtarı (FAMILY_VIEW_TOKEN) veya güvenli Tailscale HTTPS üzerinden erişin.',
      };
    } else {
      await refreshQueki();
      queki = {
        id: 'queki',
        name: 'Queki Görevleri',
        connected: !quekiCache.error || quekiCache.items.length > 0,
        status: quekiCache.error ? (quekiCache.items.length > 0 ? 'stale' : 'error') : 'ok',
        adapterState: quekiCache.error ? (quekiCache.items.length > 0 ? 'stale' : 'error') : 'live',
        tasks: quekiCache.items,
        message: quekiCache.error
          ? `Queki bağlantısı hatası (${quekiCache.error}).`
          : `${quekiCache.items.length} görev senkronize edildi.`,
      };
    }

    // Aile Takvimi durumu
    let calendar;
    if (!rawCalUrl) {
      calendar = {
        id: 'family-calendar',
        name: 'Aile Takvimi (Nextcloud)',
        connected: false,
        status: nextcloudInfo.up ? 'auth_required' : 'unconfigured',
        adapterState: 'ready_unconfigured',
        serviceReachable: nextcloudInfo.up,
        serviceLatencyMs: nextcloudInfo.ms,
        events: [],
        message: nextcloudInfo.up
          ? `Nextcloud servisi çalışıyor (${nextcloudInfo.ms ?? 0}ms). Salt okunur ICS/JSON takvim adaptörü hazır; yetkili bağlantı bekleniyor.`
          : 'Salt okunur takvim adaptörü kurulu ve hazır; yetkili bağlantı bekleniyor.',
        securePanelUrl: null,
        securePanelLabel: 'Güvenli Nextcloud Takvim',
        requiredConfig: ['FAMILY_CALENDAR_ICS_URL'],
        missingStep:
          'Salt okunur ICS/JSON bağlantısı tanımlansa dahi özel takvim verisi korumasız LAN paneline gönderilmez; güvenli Tailscale HTTPS kullanın.',
      };
    } else if (!allowed) {
      calendar = {
        id: 'family-calendar',
        name: 'Aile Takvimi (Nextcloud)',
        connected: false,
        status: 'auth_required',
        adapterState: 'protected_lan',
        serviceReachable: nextcloudInfo.up,
        serviceLatencyMs: nextcloudInfo.ms,
        events: [],
        message: 'Aile takvimi kişisel veri içerdiği için korumasız düz-HTTP LAN paneline gönderilmez.',
        securePanelUrl: null,
        securePanelLabel: 'Güvenli Nextcloud Takvim',
        missingStep: 'Yetkili aile anahtarı (FAMILY_VIEW_TOKEN) veya güvenli Tailscale HTTPS üzerinden erişin.',
      };
    } else {
      await refreshCalendar();
      calendar = {
        id: 'family-calendar',
        name: 'Aile Takvimi (Nextcloud)',
        connected: !calCache.error || calCache.items.length > 0,
        status: calCache.error ? (calCache.items.length > 0 ? 'stale' : 'error') : 'ok',
        adapterState: calCache.error ? (calCache.items.length > 0 ? 'stale' : 'error') : 'live',
        serviceReachable: nextcloudInfo.up,
        serviceLatencyMs: nextcloudInfo.ms,
        events: calCache.items,
        securePanelUrl: null,
        securePanelLabel: 'Güvenli Nextcloud Takvim',
        message: calCache.error
          ? `Takvim bağlantısı hatası (${calCache.error}).`
          : `Önümüzdeki 7 günde ${calCache.items.length} etkinlik.`,
      };
    }

    return [queki, calendar];
  }

  return { getItems };
}

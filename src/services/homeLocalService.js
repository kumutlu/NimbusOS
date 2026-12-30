import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { CAT_ALERT_DIR, HOME_HUB_URL, TIMINGS, URLS, USER_AGENT } from '../config.js';
import { createBambuAdapter } from './adapters/bambuAdapter.js';
import { createFamilyAdapter } from './adapters/familyAdapter.js';
import { createPiholeAdapter } from './adapters/piholeAdapter.js';
import { createTuyaHumidityAdapter } from './adapters/tuyaHumidityAdapter.js';
import { createZigbeeAdapter } from './adapters/zigbeeAdapter.js';

const execFileAsync = promisify(execFile);

async function fetchJson(url, fetchImpl, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/json',
      },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

export function buildFallbackServerMetrics() {
  const total = os.totalmem();
  const available = os.freemem();
  const used = Math.max(0, total - available);
  return {
    hostname: 'Server',
    source: 'Yerel Node.js (os)',
    ready: true,
    cpuPercent: null,
    memory: {
      total,
      available,
      used,
      percent: total > 0 ? Number(((used / total) * 100).toFixed(1)) : null,
    },
    disks: [],
    temperatures: [],
    batteries: [],
    network: {},
    uptimeSeconds: os.uptime(),
    load: os.loadavg().map((n) => Number(n.toFixed(2))),
  };
}

export function parseHomeHubMetrics(hubJson) {
  if (!hubJson || typeof hubJson !== 'object' || hubJson.ready === false) {
    return null;
  }
  return {
    hostname: 'Server',
    source: 'Home Server Hub',
    ready: true,
    cpuPercent: typeof hubJson.cpu_percent === 'number' ? hubJson.cpu_percent : null,
    memory: hubJson.memory || null,
    disks: Array.isArray(hubJson.disks) ? hubJson.disks : [],
    temperatures: Array.isArray(hubJson.temperatures) ? hubJson.temperatures : [],
    batteries: Array.isArray(hubJson.batteries) ? hubJson.batteries : [],
    network: hubJson.network || {},
    uptimeSeconds: typeof hubJson.uptime_seconds === 'number' ? hubJson.uptime_seconds : null,
    load: Array.isArray(hubJson.load) ? hubJson.load.map((n) => Number(Number(n).toFixed(2))) : [],
    checkedAt:
      typeof hubJson.checked_at === 'number' ? new Date(hubJson.checked_at * 1000).toISOString() : null,
  };
}

async function readJsonSafe(filePath) {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function parsePiholeStatusText(stdout) {
  if (typeof stdout !== 'string' || !stdout.trim()) {
    return { installed: false, running: false, blockingEnabled: null };
  }
  const running = /FTL is listening/i.test(stdout) || /DNS service is listening/i.test(stdout);
  let blockingEnabled = null;
  if (/blocking is enabled/i.test(stdout)) blockingEnabled = true;
  if (/blocking is disabled/i.test(stdout)) blockingEnabled = false;
  return { installed: true, running, blockingEnabled };
}

export function createHomeLocalService(options = {}) {
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const nowFn = options.nowFn || (() => Date.now());
  const homeHubUrl = options.homeHubUrl || HOME_HUB_URL;
  const catAlertDir = options.catAlertDir || CAT_ALERT_DIR;
  const internetProbeUrl = options.internetProbeUrl || URLS.internetProbeUrl;
  const refreshMs = options.refreshMs ?? TIMINGS.systemRefreshMs;
  const piholeCliTtlMs = options.piholeCliTtlMs ?? 90_000;
  const internetProbeTtlMs = options.internetProbeTtlMs ?? 60_000;
  const runPiholeCmd =
    options.runPiholeCmd ||
    (async () => {
      if (process.env.ENABLE_PIHOLE_CLI !== '1') return '';
      const { stdout } = await execFileAsync('pihole', ['status'], { timeout: 3000 });
      return stdout;
    });

  const bambuAdapter = options.bambuAdapter || createBambuAdapter({ fetchImpl, nowFn });
  const tuyaHumidityAdapter = options.tuyaHumidityAdapter || createTuyaHumidityAdapter({ fetchImpl, nowFn });
  const piholeAdapter = options.piholeAdapter || createPiholeAdapter({ fetchImpl, nowFn });
  const zigbeeAdapter = options.zigbeeAdapter || createZigbeeAdapter({ fetchImpl, nowFn });
  const familyAdapter = options.familyAdapter || createFamilyAdapter({ fetchImpl, nowFn });

  let systemCache = null;
  let lastSystemMs = 0;
  let piholeCliCache = { value: null, hasValue: false, fetchedAt: 0 };
  let internetProbeCache = { value: null, fetchedAt: 0 };

  async function probeInternet(force = false) {
    const nowMs = nowFn();
    if (!force && internetProbeCache.value && nowMs - internetProbeCache.fetchedAt < internetProbeTtlMs) {
      return internetProbeCache.value;
    }
    const start = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    let result;
    try {
      const res = await fetchImpl(internetProbeUrl, {
        method: 'GET',
        signal: controller.signal,
        headers: { 'User-Agent': USER_AGENT },
      });
      const latencyMs = Date.now() - start;
      result = {
        online: res.ok,
        statusCode: res.status,
        latencyMs,
        checkedAt: new Date(nowMs).toISOString(),
      };
    } catch {
      result = {
        online: false,
        statusCode: null,
        latencyMs: null,
        checkedAt: new Date(nowMs).toISOString(),
      };
    } finally {
      clearTimeout(timer);
    }
    internetProbeCache = { value: result, fetchedAt: nowMs };
    return result;
  }

  async function readPiholeCliCached(force = false) {
    const nowMs = nowFn();
    if (!force && piholeCliCache.hasValue && nowMs - piholeCliCache.fetchedAt < piholeCliTtlMs) {
      return piholeCliCache.value;
    }
    const stdout = await runPiholeCmd().catch(() => null);
    piholeCliCache = { value: stdout, hasValue: true, fetchedAt: nowMs };
    return stdout;
  }

  async function getSystemStatus({ force = false } = {}) {
    const nowMs = nowFn();
    if (!force && systemCache && nowMs - lastSystemMs < refreshMs) {
      return systemCache;
    }

    lastSystemMs = nowMs;
    const checkedAt = new Date(nowMs).toISOString();

    const [metricsRes, healthRes, internet, piholeRes, piholeSummaryRes] = await Promise.all([
      homeHubUrl && fetchJson(`${homeHubUrl}/api/metrics`, fetchImpl, 3000).catch(() => null),
      homeHubUrl && fetchJson(`${homeHubUrl}/api/health`, fetchImpl, 3000).catch(() => null),
      probeInternet(force),
      readPiholeCliCached(force),
      piholeAdapter.getAggregateSummary({ force }).catch(() => ({
        adapterState: 'error',
        summary: null,
        error: 'Pi-hole özet adaptörü hatası',
      })),
    ]);

    const server = parseHomeHubMetrics(metricsRes) || buildFallbackServerMetrics();
    const services = Array.isArray(healthRes?.services) ? healthRes.services : [];
    const piholeService = services.find((s) => s.id === 'pihole') || null;
    const piholeCli = parsePiholeStatusText(piholeRes);
    const hasPihole = piholeCli.installed || Boolean(piholeService);

    const pihole = {
      installed: hasPihole,
      running: piholeCli.running || piholeService?.state === 'up',
      blockingEnabled: piholeSummaryRes.summary?.blockingEnabled ?? piholeCli.blockingEnabled,
      latencyMs: typeof piholeService?.ms === 'number' ? piholeService.ms : null,
      adapterState: piholeSummaryRes.adapterState,
      summary: piholeSummaryRes.summary || null,
      summaryError: piholeSummaryRes.error || null,
      requiredConfig: piholeSummaryRes.requiredConfig || ['PIHOLE_APP_PASSWORD'],
      securePanelUrl: null,
      securePanelLabel: 'Güvenli Pi-hole Paneli',
      statsNote: piholeSummaryRes.summary
        ? 'Yalnızca günlük toplu sorgu ve engelleme sayıları gösterilir; alan adı ve istemci geçmişi alınmaz.'
        : hasPihole
          ? 'Pi-hole servisi çalışıyor. Toplu günlük istatistik adaptörü kurulu; yetkilendirme bekliyor.'
          : 'Bu cihazda Pi-hole servisi tespit edilmedi.',
      missingStep: piholeSummaryRes.summary
        ? null
        : hasPihole
          ? 'sunucu ortamında PIHOLE_APP_PASSWORD (veya PIHOLE_SUMMARY_URL) tanımlanmalı.'
          : null,
    };

    systemCache = {
      status: metricsRes ? 'ok' : 'partial',
      checkedAt,
      homeHubConnected: Boolean(metricsRes || healthRes),
      server,
      services,
      pihole,
      internet,
    };
    return systemCache;
  }

  async function getHomeDevices() {
    const checkedAt = new Date(nowFn()).toISOString();
    // Güvenlik: Yalnızca gizli olmayan çalışma takvimi okunur; şifre, oturum, algılama skorları veya kamera akışı ASLA LAN paneline sunulmaz.
    const [schedule, bambu, bambulabHumidity, zigbee] = await Promise.all([
      catAlertDir && readJsonSafe(path.join(catAlertDir, 'schedule-state.json')),
      bambuAdapter.getStatus(),
      tuyaHumidityAdapter.getStatus(),
      zigbeeAdapter.getStatus(),
    ]);

    const camera = {
      id: 'garden-watch',
      name: 'Bahçe Kamerası (Garden Watch)',
      connected: Boolean(schedule),
      status: schedule ? 'auth_required' : 'unconfigured',
      adapterState: schedule ? 'auth_required' : 'ready_unconfigured',
      schedule: schedule
        ? {
            enabled: Boolean(schedule.enabled),
            nightStopStart: typeof schedule.night_stop_start === 'string' ? schedule.night_stop_start : null,
            nightStopEnd: typeof schedule.night_stop_end === 'string' ? schedule.night_stop_end : null,
          }
        : null,
      message:
        'Kamera akışı ve olay kayıtları güvenlik nedeniyle yalnızca yetkili Tailscale HTTPS panelinden açılır; bu ekranda açık yayın yapılmaz.',
      securePanelUrl: null,
      securePanelLabel: 'Güvenli Garden Watch Paneli',
      missingStep:
        'Canlı kamera akışı ve olay kayıtları korumasız LAN paneline açılmaz; Tailscale bağlı cihazda güvenli HTTPS panelinden oturum açın.',
    };

    return {
      status: 'ok',
      checkedAt,
      devices: [bambu, bambulabHumidity, camera, zigbee],
    };
  }

  async function getFamilyStatus(reqMeta = {}) {
    const checkedAt = new Date(nowFn()).toISOString();
    // Güvenlik: Nextcloud için yalnızca servis erişilebilirlik durumu okunur; özel aile verisi veya oturum asla atlatılmaz/sunulmaz.
    const healthRes = homeHubUrl && await fetchJson(`${homeHubUrl}/api/health`, fetchImpl, 3000).catch(() => null);
    const services = Array.isArray(healthRes?.services) ? healthRes.services : [];
    const nextcloudSvc = services.find((s) => s.id === 'nextcloud') || null;
    const nextcloudUp = Boolean(
      nextcloudSvc && (nextcloudSvc.state === 'up' || nextcloudSvc.state === 'redirect' || nextcloudSvc.state === 'auth')
    );

    const items = await familyAdapter.getItems(reqMeta, {
      up: nextcloudUp,
      ms: typeof nextcloudSvc?.ms === 'number' ? nextcloudSvc.ms : null,
    });

    return {
      status: 'ok',
      checkedAt,
      privacyNote:
        'Aile verileri gizlilik nedeniyle korumasız LAN paneline sunulmaz; yalnızca yetkili ve salt okunur erişimle görüntülenir.',
      items,
    };
  }

  async function close() {
    bambuAdapter.close?.();
    await piholeAdapter.close?.();
  }

  return { getSystemStatus, getHomeDevices, getFamilyStatus, close };
}

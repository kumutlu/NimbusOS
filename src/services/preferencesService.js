import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export function resolveStateDir(env = process.env) {
  const custom = typeof env.NOTTINGHAM_STATE_DIR === 'string' ? env.NOTTINGHAM_STATE_DIR.trim() : '';
  if (custom) return custom;
  return path.join(os.homedir(), '.local', 'state', 'nottingham-live-community');
}

export async function writeJsonAtomic(filePath, data, { mode = 0o600 } = {}) {
  const dir = path.dirname(filePath);
  await fsp.mkdir(dir, { recursive: true, mode: 0o700 });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  const payload = JSON.stringify(data, null, 2);
  await fsp.writeFile(tmpPath, payload, { encoding: 'utf8', mode });
  await fsp.rename(tmpPath, filePath);
}

export function readJsonSyncSafe(filePath, fallback = null) {
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export const DEFAULT_RULES_CONFIG = Object.freeze({
  version: 4,
  bambu: Object.freeze({
    enabled: true,
    notifyStarted: true,
    notifyCompleted: true,
    notifyPaused: true,
    notifyFailed: true,
    notifyFilamentRunout: true,
    notifyError: true,
    notifyOffline: true,
    notifyOnline: true,
    remainingThresholds: Object.freeze([5, 10, 15]),
    customRemainingMin: null,
    offlineGraceSec: 90,
  }),
  humidity: Object.freeze({
    enabled: true,
    highHumidityWarn: 60,
    highHumidityCrit: 70,
    lowHumidityWarn: 30,
    highTempWarn: 28,
    lowTempWarn: 12,
    batteryLowPercent: 20,
    minDurationMin: 5,
    hysteresisHumidity: 3,
    hysteresisTemp: 1,
    notifyRecovery: true,
    notifyOffline: true,
  }),
  weather: Object.freeze({
    enabled: true,
    rainProbThreshold: 70,
    snowExpected: true,
    windKmhThreshold: 50,
    lowTempC: 2,
    highTempC: 28,
    frostRisk: true,
    aqiChange: true,
    cooldownMin: 180,
  }),
  news: Object.freeze({
    enabled: true,
    frequency: 'breaking_only', // breaking_only | important | selected_topics | daily_digest | off
    topics: Object.freeze(['world', 'tech', 'ai', 'science', 'nottingham']),
    countries: Object.freeze(['gb', 'tr']),
  }),
  homeServer: Object.freeze({
    enabled: true,
    cpuTempC: 80,
    diskPercent: 85,
    freeDiskGb: 10,
    notifyServiceDown: true,
    notifyPiholeDown: true,
    notifyInternetDown: true,
    notifyRecovery: true,
    sustainedChecks: 2,
    cooldownMin: 30,
  }),
  family: Object.freeze({
    enabled: true,
    privacySafeOnly: true,
  }),
});

function numClamp(v, min, max, fallback) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function boolOr(v, fallback) {
  return typeof v === 'boolean' ? v : fallback;
}

const VALID_NEWS_FREQ = new Set(['breaking_only', 'important', 'selected_topics', 'daily_digest', 'off']);

export function normalizeRulesConfig(input = {}) {
  const base = DEFAULT_RULES_CONFIG;
  const src = input && typeof input === 'object' ? input : {};
  const b = src.bambu || {};
  const h = src.humidity || {};
  const w = src.weather || {};
  const n = src.news || {};
  const s = src.homeServer || {};
  const f = src.family || {};

  const rawThresh = Array.isArray(b.remainingThresholds)
    ? [...new Set(b.remainingThresholds.map((x) => Math.round(Number(x))).filter((x) => Number.isFinite(x) && x >= 1 && x <= 240))].sort((a, c) => a - c)
    : [...base.bambu.remainingThresholds];

  const customMin = b.customRemainingMin === null || b.customRemainingMin === '' || b.customRemainingMin === undefined
    ? null
    : Math.round(numClamp(b.customRemainingMin, 1, 240, 20));

  const highWarn = numClamp(h.highHumidityWarn, 20, 95, base.humidity.highHumidityWarn);
  const highCrit = Math.max(highWarn + 1, numClamp(h.highHumidityCrit, 25, 99, base.humidity.highHumidityCrit));

  return {
    version: 4,
    bambu: {
      enabled: boolOr(b.enabled, base.bambu.enabled),
      notifyStarted: boolOr(b.notifyStarted, base.bambu.notifyStarted),
      notifyCompleted: boolOr(b.notifyCompleted, base.bambu.notifyCompleted),
      notifyPaused: boolOr(b.notifyPaused, base.bambu.notifyPaused),
      notifyFailed: boolOr(b.notifyFailed, base.bambu.notifyFailed),
      notifyFilamentRunout: boolOr(b.notifyFilamentRunout, base.bambu.notifyFilamentRunout),
      notifyError: boolOr(b.notifyError, base.bambu.notifyError),
      notifyOffline: boolOr(b.notifyOffline, base.bambu.notifyOffline),
      notifyOnline: boolOr(b.notifyOnline, base.bambu.notifyOnline),
      remainingThresholds: rawThresh.slice(0, 6),
      customRemainingMin: customMin,
      offlineGraceSec: Math.round(numClamp(b.offlineGraceSec, 30, 600, base.bambu.offlineGraceSec)),
    },
    humidity: {
      enabled: boolOr(h.enabled, base.humidity.enabled),
      highHumidityWarn: Math.round(highWarn),
      highHumidityCrit: Math.round(highCrit),
      lowHumidityWarn: Math.round(numClamp(h.lowHumidityWarn, 5, 60, base.humidity.lowHumidityWarn)),
      highTempWarn: Number(numClamp(h.highTempWarn, 10, 50, base.humidity.highTempWarn).toFixed(1)),
      lowTempWarn: Number(numClamp(h.lowTempWarn, -10, 25, base.humidity.lowTempWarn).toFixed(1)),
      batteryLowPercent: Math.round(numClamp(h.batteryLowPercent, 5, 50, base.humidity.batteryLowPercent)),
      minDurationMin: Math.round(numClamp(h.minDurationMin, 1, 60, base.humidity.minDurationMin)),
      hysteresisHumidity: Number(numClamp(h.hysteresisHumidity, 1, 15, base.humidity.hysteresisHumidity).toFixed(1)),
      hysteresisTemp: Number(numClamp(h.hysteresisTemp, 0.5, 5, base.humidity.hysteresisTemp).toFixed(1)),
      notifyRecovery: boolOr(h.notifyRecovery, base.humidity.notifyRecovery),
      notifyOffline: boolOr(h.notifyOffline, base.humidity.notifyOffline),
    },
    weather: {
      enabled: boolOr(w.enabled, base.weather.enabled),
      rainProbThreshold: Math.round(numClamp(w.rainProbThreshold, 20, 100, base.weather.rainProbThreshold)),
      snowExpected: boolOr(w.snowExpected, base.weather.snowExpected),
      windKmhThreshold: Math.round(numClamp(w.windKmhThreshold, 20, 140, base.weather.windKmhThreshold)),
      lowTempC: Number(numClamp(w.lowTempC, -20, 20, base.weather.lowTempC).toFixed(1)),
      highTempC: Number(numClamp(w.highTempC, 18, 50, base.weather.highTempC).toFixed(1)),
      frostRisk: boolOr(w.frostRisk, base.weather.frostRisk),
      aqiChange: boolOr(w.aqiChange, base.weather.aqiChange),
      cooldownMin: Math.round(numClamp(w.cooldownMin, 15, 720, base.weather.cooldownMin)),
    },
    news: {
      enabled: boolOr(n.enabled, base.news.enabled),
      frequency: VALID_NEWS_FREQ.has(n.frequency) ? n.frequency : base.news.frequency,
      topics: Array.isArray(n.topics) ? n.topics.map((x) => String(x).slice(0, 40)).slice(0, 20) : [...base.news.topics],
      countries: Array.isArray(n.countries) ? n.countries.map((x) => String(x).slice(0, 12)).slice(0, 12) : [...base.news.countries],
    },
    homeServer: {
      enabled: boolOr(s.enabled, base.homeServer.enabled),
      cpuTempC: Math.round(numClamp(s.cpuTempC, 50, 105, base.homeServer.cpuTempC)),
      diskPercent: Math.round(numClamp(s.diskPercent, 50, 99, base.homeServer.diskPercent)),
      freeDiskGb: Math.round(numClamp(s.freeDiskGb, 1, 100, base.homeServer.freeDiskGb)),
      notifyServiceDown: boolOr(s.notifyServiceDown, base.homeServer.notifyServiceDown),
      notifyPiholeDown: boolOr(s.notifyPiholeDown, base.homeServer.notifyPiholeDown),
      notifyInternetDown: boolOr(s.notifyInternetDown, base.homeServer.notifyInternetDown),
      notifyRecovery: boolOr(s.notifyRecovery, base.homeServer.notifyRecovery),
      sustainedChecks: Math.round(numClamp(s.sustainedChecks, 1, 10, base.homeServer.sustainedChecks)),
      cooldownMin: Math.round(numClamp(s.cooldownMin, 5, 240, base.homeServer.cooldownMin)),
    },
    family: {
      enabled: boolOr(f.enabled, base.family.enabled),
      privacySafeOnly: true,
    },
  };
}

export function createPreferencesService(options = {}) {
  const stateDir = options.stateDir || resolveStateDir();
  const filePath = options.filePath || path.join(stateDir, 'rules-config.json');
  const persist = options.persist !== false;

  let config = persist
    ? normalizeRulesConfig(readJsonSyncSafe(filePath, DEFAULT_RULES_CONFIG))
    : normalizeRulesConfig(options.initialConfig || DEFAULT_RULES_CONFIG);

  function getRules() {
    return structuredClone(config);
  }

  async function updateRules(partial) {
    const merged = {
      bambu: { ...config.bambu, ...(partial?.bambu || {}) },
      humidity: { ...config.humidity, ...(partial?.humidity || {}) },
      weather: { ...config.weather, ...(partial?.weather || {}) },
      news: { ...config.news, ...(partial?.news || {}) },
      homeServer: { ...config.homeServer, ...(partial?.homeServer || {}) },
      family: { ...config.family, ...(partial?.family || {}) },
    };
    config = normalizeRulesConfig(merged);
    if (persist) {
      await writeJsonAtomic(filePath, config);
    }
    return getRules();
  }

  async function resetRules(section = null) {
    if (section && Object.prototype.hasOwnProperty.call(DEFAULT_RULES_CONFIG, section)) {
      return updateRules({ [section]: DEFAULT_RULES_CONFIG[section] });
    }
    config = normalizeRulesConfig(DEFAULT_RULES_CONFIG);
    if (persist) {
      await writeJsonAtomic(filePath, config);
    }
    return getRules();
  }

  return { getRules, updateRules, resetRules, filePath };
}

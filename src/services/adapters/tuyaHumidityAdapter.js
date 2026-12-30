import { USER_AGENT } from '../../config.js';
import { sanitizePlainText } from '../feedParser.js';

const MAX_HISTORY_POINTS = 288;
const VALID_BATTERY_STATES = new Set(['high', 'middle', 'medium', 'low']);

function finiteNum(v) {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function validIso(v) {
  if (typeof v !== 'string' || !v.trim()) return null;
  const ms = Date.parse(v);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

export function isLoopbackHttpUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return null;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'http:') return null;
    const host = parsed.hostname.toLowerCase();
    if (host === '127.0.0.1' || host === 'localhost' || host === '[::1]' || host === '::1') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function sanitizeHumidityHistory(rawList) {
  if (!Array.isArray(rawList)) return [];
  const cleaned = [];
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const t = validIso(item.t);
    if (!t) continue;
    const temp = finiteNum(item.temperatureC);
    const hum = finiteNum(item.humidityPercent);
    if (temp === null && hum === null) continue;
    if (temp !== null && (temp < -40 || temp > 85)) continue;
    if (hum !== null && (hum < 0 || hum > 100)) continue;
    const bat = finiteNum(item.batteryPercent);
    cleaned.push({
      t,
      temperatureC: temp !== null ? Number(temp.toFixed(1)) : null,
      humidityPercent: hum !== null ? Number(hum.toFixed(1)) : null,
      batteryPercent: bat !== null && bat >= 0 && bat <= 100 ? Math.round(bat) : null,
    });
  }
  cleaned.sort((a, b) => a.t.localeCompare(b.t));
  if (cleaned.length <= MAX_HISTORY_POINTS) return cleaned;
  // Downsample evenly while always keeping the newest real reading.
  const step = (cleaned.length - 1) / (MAX_HISTORY_POINTS - 1);
  const out = [];
  for (let i = 0; i < MAX_HISTORY_POINTS; i += 1) {
    out.push(cleaned[Math.round(i * step)]);
  }
  return out;
}

export function parseTuyaHumidityPayload(json, fallbackCheckedAt = new Date().toISOString()) {
  if (!json || typeof json !== 'object') {
    throw new Error('Geçersiz Tuya sensör yanıtı');
  }

  const deviceName = sanitizePlainText(String(json.deviceName || 'Indoor Sensor'), 64) || 'Indoor Sensor';
  const paired = Boolean(json.paired);
  const matched = Boolean(json.matched);
  const online = typeof json.online === 'boolean' ? json.online : null;
  const rawStatus = typeof json.status === 'string' ? json.status.trim().toLowerCase() : 'pairing_required';
  const checkedAt = validIso(json.checkedAt) || fallbackCheckedAt;

  const rawSensor = json.sensor && typeof json.sensor === 'object' ? json.sensor : null;
  let sensor = null;
  if (rawSensor) {
    const temp = finiteNum(rawSensor.temperatureC);
    const hum = finiteNum(rawSensor.humidityPercent);
    const bat = finiteNum(rawSensor.batteryPercent);
    const batState =
      typeof rawSensor.batteryState === 'string' && VALID_BATTERY_STATES.has(rawSensor.batteryState.toLowerCase())
        ? rawSensor.batteryState.toLowerCase()
        : null;
    if (temp !== null || hum !== null) {
      sensor = {
        temperatureC: temp !== null && temp >= -40 && temp <= 85 ? Number(temp.toFixed(1)) : null,
        humidityPercent: hum !== null && hum >= 0 && hum <= 100 ? Number(hum.toFixed(1)) : null,
        batteryPercent: bat !== null && bat >= 0 && bat <= 100 ? Math.round(bat) : null,
        batteryState: bat === null ? batState : null,
        observedAt: validIso(rawSensor.observedAt) || checkedAt,
      };
    }
  }

  const history24h = sanitizeHumidityHistory(json.history24h);
  const rawStats = json.stats24h && typeof json.stats24h === 'object' ? json.stats24h : {};
  const tempVals = history24h.map((p) => p.temperatureC).filter((v) => v !== null);
  const humVals = history24h.map((p) => p.humidityPercent).filter((v) => v !== null);
  if (sensor?.temperatureC !== null && sensor?.temperatureC !== undefined) tempVals.push(sensor.temperatureC);
  if (sensor?.humidityPercent !== null && sensor?.humidityPercent !== undefined) humVals.push(sensor.humidityPercent);
  const stats24h = {
    minHumidity: finiteNum(rawStats.minHumidity) ?? (humVals.length ? Math.min(...humVals) : null),
    maxHumidity: finiteNum(rawStats.maxHumidity) ?? (humVals.length ? Math.max(...humVals) : null),
    minTempC: finiteNum(rawStats.minTempC) ?? (tempVals.length ? Math.min(...tempVals) : null),
    maxTempC: finiteNum(rawStats.maxTempC) ?? (tempVals.length ? Math.max(...tempVals) : null),
    sampleCount:
      typeof rawStats.sampleCount === 'number' && Number.isFinite(rawStats.sampleCount) && rawStats.sampleCount >= 0
        ? Math.round(rawStats.sampleCount)
        : history24h.length,
  };

  let adapterState;
  let connected = false;
  let message;
  let missingStep = null;

  if (!paired || rawStatus === 'pairing_required') {
    adapterState = 'pairing_required';
    message =
      'Yerel resmi Tuya köprüsü kurulu ve hazır. Smart Life User Code ve QR onayı ile eşleştirme bekleniyor.';
    missingStep = 'Mac üzerindeki özel kurulum ekranında Smart Life User Code girip QR kodunu onaylayın.';
  } else if (rawStatus === 'device_not_found' || (paired && !matched && rawStatus !== 'error')) {
    adapterState = 'empty';
    message = `Smart Life hesabı eşleştirildi ancak "${deviceName}" sensörü bulunamadı.`;
    missingStep = `Smart Life uygulamasında cihaz adının "${deviceName}" olduğundan emin olun.`;
  } else if (rawStatus === 'waiting_for_report') {
    adapterState = 'waiting_for_report';
    connected = false;
    message =
      'Indoor Sensor eşleştirildi ve çevrimiçi. İlk canlı sensör raporu (SharingMQ) bekleniyor.';
    missingStep = null;
  } else if (rawStatus === 'live' && sensor) {
    adapterState = 'live';
    connected = true;
    message = 'Salt okunur Smart Life (Tuya) canlı ölçüm akışı bağlı.';
  } else if ((rawStatus === 'offline' || rawStatus === 'stale') && sensor) {
    adapterState = 'stale';
    message =
      rawStatus === 'offline'
        ? 'Sensör şu an çevrimdışı; son gerçek ölçüm gösteriliyor.'
        : 'Yeni ölçüm alınamadı; son gerçek ölçüm gösteriliyor.';
  } else if (rawStatus === 'offline') {
    adapterState = 'stale';
    message = 'Sensör çevrimdışı ve henüz kayıtlı ölçüm yok.';
  } else {
    adapterState = 'error';
    message = 'Tuya köprüsü sensör verisini şu an okuyamıyor.';
  }

  return {
    id: 'bambulab-humidity',
    name: deviceName,
    connected,
    status: adapterState,
    adapterState,
    paired,
    matched,
    online,
    sensor,
    history24h,
    stats24h,
    observedAt: sensor?.observedAt || checkedAt,
    message,
    missingStep,
    securePanelUrl: null,
    securePanelLabel: null,
  };
}

export function createTuyaHumidityAdapter(options = {}) {
  const env = options.env || process.env;
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const nowFn = options.nowFn || (() => Date.now());
  const cacheTtlMs = options.cacheTtlMs ?? 30_000;
  const rawUrl = options.bridgeUrl ?? env.TUYA_HUMIDITY_URL ?? '';
  const bridgeUrl = isLoopbackHttpUrl(rawUrl);

  let cache = { value: null, fetchedAt: 0 };
  let lastLiveValue = null;

  async function getStatus({ force = false } = {}) {
    const nowMs = nowFn();
    const checkedAt = new Date(nowMs).toISOString();

    if (!rawUrl.trim()) {
      return {
        id: 'bambulab-humidity',
        name: 'Indoor Sensor',
        connected: false,
        status: 'ready_unconfigured',
        adapterState: 'ready_unconfigured',
        paired: false,
        matched: false,
        online: null,
        sensor: null,
        history24h: [],
        stats24h: { minHumidity: null, maxHumidity: null, minTempC: null, maxTempC: null, sampleCount: 0 },
        requiredConfig: ['TUYA_HUMIDITY_URL'],
        message: 'Salt okunur Tuya nem sensörü adaptörü kurulu; yerel loopback köprü adresi bekleniyor.',
        missingStep: 'sunucu ortamında TUYA_HUMIDITY_URL tanımlanmalı.',
        securePanelUrl: null,
        securePanelLabel: null,
      };
    }

    if (!bridgeUrl) {
      return {
        id: 'bambulab-humidity',
        name: 'Indoor Sensor',
        connected: false,
        status: 'error',
        adapterState: 'error',
        paired: false,
        matched: false,
        online: null,
        sensor: null,
        history24h: [],
        stats24h: { minHumidity: null, maxHumidity: null, minTempC: null, maxTempC: null, sampleCount: 0 },
        message: 'Güvenlik kısıtı: Tuya köprü adresi yalnızca yerel loopback (127.0.0.1 / localhost) olabilir.',
        missingStep: 'TUYA_HUMIDITY_URL ayarını yerel 127.0.0.1 adresi ile güncelleyin.',
        securePanelUrl: null,
        securePanelLabel: null,
      };
    }

    if (!force && cache.value && nowMs - cache.fetchedAt < cacheTtlMs) {
      return cache.value;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    try {
      const res = await fetchImpl(bridgeUrl, {
        signal: controller.signal,
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'application/json',
        },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      const parsed = parseTuyaHumidityPayload(json, checkedAt);
      if (parsed.adapterState === 'live' && parsed.sensor) {
        lastLiveValue = parsed;
      }
      cache = { value: parsed, fetchedAt: nowMs };
      return parsed;
    } catch {
      const fallback = lastLiveValue
        ? {
            ...lastLiveValue,
            connected: false,
            status: 'stale',
            adapterState: 'stale',
            message: 'Yerel Tuya köprüsüne şu an ulaşılamıyor; son gerçek ölçüm gösteriliyor.',
          }
        : {
            id: 'bambulab-humidity',
            name: 'Indoor Sensor',
            connected: false,
            status: 'error',
            adapterState: 'error',
            paired: false,
            matched: false,
            online: null,
            sensor: null,
            history24h: [],
            stats24h: { minHumidity: null, maxHumidity: null, minTempC: null, maxTempC: null, sampleCount: 0 },
            message: 'Yerel Tuya köprüsüne şu an ulaşılamıyor.',
            missingStep: 'Köprü servisinin çalıştığını kontrol edin.',
            securePanelUrl: null,
            securePanelLabel: null,
          };
      cache = { value: fallback, fetchedAt: nowMs };
      return fallback;
    } finally {
      clearTimeout(timer);
    }
  }

  return { getStatus };
}

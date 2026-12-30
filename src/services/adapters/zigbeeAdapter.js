import { USER_AGENT } from '../../config.js';
import { sanitizePlainText } from '../feedParser.js';
import { isPrivateHttpUrl } from './bambuAdapter.js';

function numOrNull(v) {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

export function parseZigbeeSensors(json, observedAtIso = new Date().toISOString()) {
  const rawList = Array.isArray(json)
    ? json
    : Array.isArray(json?.sensors)
      ? json.sensors
      : [];

  if (rawList.length === 0) return [];

  // Home Assistant /api/states formatı tespiti
  const isHomeAssistantStates = rawList.some(
    (entry) => entry && typeof entry.entity_id === 'string' && entry.attributes && typeof entry.attributes === 'object'
  );

  if (isHomeAssistantStates) {
    const rooms = new Map();
    for (const entry of rawList) {
      if (!entry || typeof entry.entity_id !== 'string' || !entry.entity_id.startsWith('sensor.')) continue;
      const dc = entry.attributes?.device_class;
      if (dc !== 'temperature' && dc !== 'humidity' && dc !== 'battery') continue;
      const val = numOrNull(entry.state);
      if (val === null) continue;

      const friendly = sanitizePlainText(entry.attributes?.friendly_name || entry.entity_id, 60);
      const roomKey = friendly
        .replace(/\b(temperature|sıcaklık|sicaklik|humidity|nem|battery|pil)\b/gi, '')
        .replace(/[-_]+/g, ' ')
        .trim() || friendly;

      const existing = rooms.get(roomKey) || {
        id: roomKey.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').slice(0, 32) || 'sensor',
        name: roomKey,
        temperatureC: null,
        humidityPercent: null,
        batteryPercent: null,
        updatedAt: observedAtIso,
      };
      if (dc === 'temperature') existing.temperatureC = Number(val.toFixed(1));
      if (dc === 'humidity') existing.humidityPercent = Math.round(val);
      if (dc === 'battery') existing.batteryPercent = Math.round(val);
      if (typeof entry.last_updated === 'string') existing.updatedAt = entry.last_updated;
      rooms.set(roomKey, existing);
    }
    return [...rooms.values()].filter((r) => r.temperatureC !== null || r.humidityPercent !== null);
  }

  // Standart salt okunur Zigbee sensör dizisi
  const sensors = [];
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const temperatureC = numOrNull(item.temperatureC ?? item.temperature ?? item.temp);
    const humidityPercent = numOrNull(item.humidityPercent ?? item.humidity);
    if (temperatureC === null && humidityPercent === null) continue;

    const name = sanitizePlainText(item.name || item.room || item.id || 'Oda Sensörü', 60);
    const batteryPercent = numOrNull(item.batteryPercent ?? item.battery);
    sensors.push({
      id: sanitizePlainText(String(item.id || name), 32).toLowerCase().replace(/[^\p{L}\p{N}-]+/gu, '-'),
      name,
      temperatureC: temperatureC !== null ? Number(temperatureC.toFixed(1)) : null,
      humidityPercent: humidityPercent !== null ? Math.round(humidityPercent) : null,
      batteryPercent: batteryPercent !== null ? Math.round(batteryPercent) : null,
      updatedAt: typeof item.updatedAt === 'string' && item.updatedAt ? item.updatedAt : observedAtIso,
    });
  }
  return sensors;
}

export function createZigbeeAdapter(options = {}) {
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const nowFn = options.nowFn || (() => Date.now());
  const refreshMs = options.refreshMs ?? 60_000;

  const rawUrl = (options.sensorsUrl ?? process.env.ZIGBEE_SENSORS_URL ?? '').trim();
  const sensorsUrl = isPrivateHttpUrl(rawUrl);
  const bearerToken = (options.bearerToken ?? process.env.ZIGBEE_BEARER_TOKEN ?? '').trim();

  let cached = [];
  let lastFetchMs = 0;
  let lastError = null;

  async function getStatus({ force = false } = {}) {
    if (!rawUrl) {
      return {
        id: 'zigbee-climate',
        name: 'Zigbee Sıcaklık & Nem',
        connected: false,
        status: 'unconfigured',
        adapterState: 'ready_unconfigured',
        sensors: [],
        message: 'Salt okunur Zigbee sensör adaptörü kurulu ve hazır; sensör uç noktası bekleniyor.',
        requiredConfig: ['ZIGBEE_SENSORS_URL'],
        missingStep:
          'sunucu ortamında ZIGBEE_SENSORS_URL (Zigbee2MQTT köprüsü veya Home Assistant /api/states) tanımlanmalı.',
      };
    }

    if (!sensorsUrl) {
      return {
        id: 'zigbee-climate',
        name: 'Zigbee Sıcaklık & Nem',
        connected: false,
        status: 'error',
        adapterState: 'error',
        sensors: [],
        message: 'Güvenlik kısıtlaması: ZIGBEE_SENSORS_URL yalnızca özel ev ağı / loopback olabilir.',
      };
    }

    const nowMs = nowFn();
    if (!force && cached.length > 0 && nowMs - lastFetchMs < refreshMs) {
      return {
        id: 'zigbee-climate',
        name: 'Zigbee Sıcaklık & Nem',
        connected: true,
        status: 'ok',
        adapterState: 'live',
        sensors: cached,
        message: `${cached.length} oda sensörü canlı bağlı.`,
      };
    }

    lastFetchMs = nowMs;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const headers = { 'User-Agent': USER_AGENT, Accept: 'application/json' };
      if (bearerToken) headers.Authorization = `Bearer ${bearerToken}`;
      const res = await fetchImpl(sensorsUrl, { method: 'GET', signal: controller.signal, headers });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      const parsed = parseZigbeeSensors(json, new Date(nowMs).toISOString());
      cached = parsed;
      lastError = null;
      return {
        id: 'zigbee-climate',
        name: 'Zigbee Sıcaklık & Nem',
        connected: parsed.length > 0,
        status: parsed.length > 0 ? 'ok' : 'empty',
        adapterState: parsed.length > 0 ? 'live' : 'empty',
        sensors: parsed,
        message: parsed.length > 0 ? `${parsed.length} oda sensörü canlı bağlı.` : 'Sensör yanıtında sıcaklık/nem verisi bulunamadı.',
      };
    } catch (err) {
      lastError = err?.message || 'Zigbee kaynağı yanıt vermedi';
      return {
        id: 'zigbee-climate',
        name: 'Zigbee Sıcaklık & Nem',
        connected: cached.length > 0,
        status: cached.length > 0 ? 'stale' : 'error',
        adapterState: cached.length > 0 ? 'stale' : 'error',
        sensors: cached,
        message: cached.length > 0 ? `Güncellenemedi (${lastError}); son sensör değerleri gösteriliyor.` : `Zigbee bağlantısı kurulamadı (${lastError}).`,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  return { getStatus };
}

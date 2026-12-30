import { USER_AGENT } from '../config.js';
import { sanitizePlainText } from './feedParser.js';

export const GEOCODING_API_BASE = 'https://geocoding-api.open-meteo.com/v1/search';

export const PRESET_LOCATIONS = Object.freeze([
  Object.freeze({
    id: 'gb:nottingham',
    name: 'Nottingham',
    admin1: 'England',
    country: 'United Kingdom',
    countryCode: 'GB',
    latitude: 52.9548,
    longitude: -1.1581,
    timezone: 'Europe/London',
  }),
  Object.freeze({
    id: 'gb:london',
    name: 'London',
    admin1: 'England',
    country: 'United Kingdom',
    countryCode: 'GB',
    latitude: 51.5072,
    longitude: -0.1276,
    timezone: 'Europe/London',
  }),
  Object.freeze({
    id: 'tr:ankara',
    name: 'Ankara',
    admin1: 'Ankara',
    country: 'Türkiye',
    countryCode: 'TR',
    latitude: 39.9334,
    longitude: 32.8597,
    timezone: 'Europe/Istanbul',
  }),
  Object.freeze({
    id: 'tr:istanbul',
    name: 'Istanbul',
    admin1: 'Istanbul',
    country: 'Türkiye',
    countryCode: 'TR',
    latitude: 41.0082,
    longitude: 28.9784,
    timezone: 'Europe/Istanbul',
  }),
]);

export function parseGeocodingResults(json) {
  const list = Array.isArray(json?.results) ? json.results : [];
  const out = [];
  for (const r of list) {
    if (!r || typeof r !== 'object') continue;
    const lat = Number(r.latitude);
    const lon = Number(r.longitude);
    const name = sanitizePlainText(String(r.name || ''), 80);
    if (!name || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    if (lat < -90 || lat > 90 || lon < -180 || lon > 180) continue;
    const countryCode = typeof r.country_code === 'string' ? r.country_code.toUpperCase().slice(0, 4) : '';
    const admin1 = sanitizePlainText(String(r.admin1 || ''), 80);
    const country = sanitizePlainText(String(r.country || ''), 80);
    const timezone = typeof r.timezone === 'string' && r.timezone.trim() ? r.timezone.trim().slice(0, 64) : 'Europe/London';
    out.push({
      id: `${countryCode.toLowerCase() || 'loc'}:${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}:${lat.toFixed(2)},${lon.toFixed(2)}`,
      name,
      admin1: admin1 || null,
      country: country || null,
      countryCode: countryCode || null,
      latitude: Number(lat.toFixed(4)),
      longitude: Number(lon.toFixed(4)),
      timezone,
    });
  }
  return out;
}

export function createLocationService(options = {}) {
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const nowFn = options.nowFn || (() => Date.now());
  const baseUrl = options.baseUrl || GEOCODING_API_BASE;
  const cache = new Map();
  const ttlMs = 30 * 60 * 1000;

  async function searchLocations(rawQuery, lang = 'en') {
    const query = String(rawQuery || '').trim().slice(0, 80);
    if (query.length < 2) {
      return { status: 'ok', query, results: PRESET_LOCATIONS };
    }
    const language = lang === 'tr' ? 'tr' : 'en';
    const key = `${language}:${query.toLowerCase()}`;
    const hit = cache.get(key);
    if (hit && nowFn() - hit.ts < ttlMs) {
      return hit.payload;
    }

    const url = `${baseUrl}?name=${encodeURIComponent(query)}&count=8&language=${language}&format=json`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    try {
      const res = await fetchImpl(url, {
        signal: controller.signal,
        headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const results = parseGeocodingResults(await res.json());
      const payload = { status: 'ok', query, results };
      if (cache.size >= 40) {
        const firstKey = cache.keys().next().value;
        cache.delete(firstKey);
      }
      cache.set(key, { ts: nowFn(), payload });
      return payload;
    } catch (err) {
      return {
        status: 'offline',
        query,
        error: err?.message || 'Geocoding unavailable',
        results: [],
      };
    } finally {
      clearTimeout(timer);
    }
  }

  return { searchLocations, presets: PRESET_LOCATIONS };
}

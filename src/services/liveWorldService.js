import { NOTTINGHAM, TIMINGS, URLS, USER_AGENT } from '../config.js';
import { sanitizeHttpUrl, sanitizePlainText } from './feedParser.js';

function haversineKm(lat1, lon1, lat2, lon2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function parseOpenSkyStates(json, origin = NOTTINGHAM, maxItems = 45) {
  const states = json?.states;
  if (!Array.isArray(states)) return [];

  const planes = [];
  for (const s of states) {
    if (!Array.isArray(s) || s.length < 11) continue;
    const icao24 = typeof s[0] === 'string' ? s[0].trim() : '';
    const callsign = typeof s[1] === 'string' ? s[1].trim() : '';
    const country = typeof s[2] === 'string' ? s[2].trim() : '';
    const lon = s[5];
    const lat = s[6];
    const baroAltM = s[7];
    const onGround = Boolean(s[8]);
    const velocityMs = s[9];
    const heading = s[10];
    const geoAltM = s[13];

    if (onGround) continue;
    if (typeof lat !== 'number' || typeof lon !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lon)) {
      continue;
    }

    const altitudeM =
      typeof geoAltM === 'number' && Number.isFinite(geoAltM)
        ? Math.round(geoAltM)
        : typeof baroAltM === 'number' && Number.isFinite(baroAltM)
          ? Math.round(baroAltM)
          : null;
    const velocityKmh =
      typeof velocityMs === 'number' && Number.isFinite(velocityMs)
        ? Math.round(velocityMs * 3.6)
        : null;
    const distanceKm = Math.round(haversineKm(origin.latitude, origin.longitude, lat, lon));

    planes.push({
      id: icao24 || callsign || `${lat.toFixed(2)},${lon.toFixed(2)}`,
      callsign: callsign || icao24.toUpperCase() || 'Uçuş',
      country,
      lat: Number(lat.toFixed(4)),
      lon: Number(lon.toFixed(4)),
      altitudeM,
      velocityKmh,
      heading: typeof heading === 'number' && Number.isFinite(heading) ? Math.round(heading) : 0,
      distanceKm,
    });
  }

  planes.sort((a, b) => a.distanceKm - b.distanceKm);
  return planes.slice(0, maxItems);
}

export function parseUsgsEarthquakes(json, maxItems = 35) {
  const features = json?.features;
  if (!Array.isArray(features)) return [];

  const quakes = [];
  for (const f of features) {
    const props = f?.properties || {};
    const coords = f?.geometry?.coordinates;
    if (!Array.isArray(coords) || coords.length < 2) continue;
    const lon = coords[0];
    const lat = coords[1];
    const depthKm = typeof coords[2] === 'number' && Number.isFinite(coords[2]) ? Number(coords[2].toFixed(1)) : null;
    const mag = typeof props.mag === 'number' && Number.isFinite(props.mag) ? Number(props.mag.toFixed(1)) : null;
    if (typeof lat !== 'number' || typeof lon !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lon)) {
      continue;
    }

    const timeMs = typeof props.time === 'number' && Number.isFinite(props.time) ? props.time : null;
    quakes.push({
      id: typeof f.id === 'string' ? f.id : `${lat},${lon},${timeMs}`,
      magnitude: mag,
      place: sanitizePlainText(props.place || 'Bilinmeyen konum', 100),
      depthKm,
      lat: Number(lat.toFixed(4)),
      lon: Number(lon.toFixed(4)),
      time: timeMs ? new Date(timeMs).toISOString() : null,
      url: sanitizeHttpUrl(props.url),
    });
  }

  quakes.sort((a, b) => {
    const ta = a.time ? Date.parse(a.time) : 0;
    const tb = b.time ? Date.parse(b.time) : 0;
    return tb - ta;
  });
  return quakes.slice(0, maxItems);
}

export function parseIssWhereTheIss(json) {
  const lat = json?.latitude;
  const lon = json?.longitude;
  if (typeof lat !== 'number' || typeof lon !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lon)) {
    throw new Error('WhereTheISS konum verisi eksik');
  }
  const ts = typeof json.timestamp === 'number' && Number.isFinite(json.timestamp) ? json.timestamp * 1000 : Date.now();
  return {
    lat: Number(lat.toFixed(4)),
    lon: Number(lon.toFixed(4)),
    altitudeKm: typeof json.altitude === 'number' ? Number(json.altitude.toFixed(1)) : null,
    velocityKmh: typeof json.velocity === 'number' ? Math.round(json.velocity) : null,
    visibility: typeof json.visibility === 'string' ? json.visibility : null,
    timestamp: new Date(ts).toISOString(),
    source: 'WhereTheISS',
  };
}

export function parseIssOpenNotify(json) {
  const lat = Number(json?.iss_position?.latitude);
  const lon = Number(json?.iss_position?.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    throw new Error('Open-Notify ISS konum verisi eksik');
  }
  const ts = typeof json.timestamp === 'number' && Number.isFinite(json.timestamp) ? json.timestamp * 1000 : Date.now();
  return {
    lat: Number(lat.toFixed(4)),
    lon: Number(lon.toFixed(4)),
    altitudeKm: null,
    velocityKmh: null,
    visibility: null,
    timestamp: new Date(ts).toISOString(),
    source: 'Open-Notify',
  };
}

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

export function createLiveWorldService(options = {}) {
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const nowFn = options.nowFn || (() => Date.now());
  const refreshMs = options.refreshMs ?? TIMINGS.liveWorldRefreshMs;
  const issRefreshMs = options.issRefreshMs ?? TIMINGS.issRefreshMs;
  const openSkyUrl = options.openSkyUrl || URLS.openSkyUk;
  const usgsUrl = options.usgsUrl || URLS.usgsQuakesDay;
  const issUrl = options.issUrl || URLS.whereTheIss;
  const issFallbackUrl = options.issFallbackUrl || URLS.openNotifyIss;

  let aircraftCache = { status: 'offline', items: [], fetchedAt: null, lastAttemptMs: 0, error: null };
  let quakesCache = { status: 'offline', items: [], fetchedAt: null, lastAttemptMs: 0, error: null };
  let issCache = { status: 'offline', data: null, fetchedAt: null, lastAttemptMs: 0, error: null };
  let inFlight = null;

  async function refreshAircraft(nowMs, iso) {
    aircraftCache.lastAttemptMs = nowMs;
    try {
      const json = await fetchJson(openSkyUrl, fetchImpl, 7000);
      const items = parseOpenSkyStates(json);
      aircraftCache = { status: 'ok', items, fetchedAt: iso, lastAttemptMs: nowMs, error: null };
    } catch (err) {
      aircraftCache = {
        ...aircraftCache,
        status: aircraftCache.items.length > 0 ? 'stale' : 'offline',
        lastAttemptMs: nowMs,
        error: err?.message || 'OpenSky yanıt vermedi',
      };
    }
  }

  async function refreshQuakes(nowMs, iso) {
    quakesCache.lastAttemptMs = nowMs;
    try {
      const json = await fetchJson(usgsUrl, fetchImpl, 7000);
      const items = parseUsgsEarthquakes(json);
      quakesCache = { status: 'ok', items, fetchedAt: iso, lastAttemptMs: nowMs, error: null };
    } catch (err) {
      quakesCache = {
        ...quakesCache,
        status: quakesCache.items.length > 0 ? 'stale' : 'offline',
        lastAttemptMs: nowMs,
        error: err?.message || 'USGS yanıt vermedi',
      };
    }
  }

  async function refreshIss(nowMs, iso) {
    issCache.lastAttemptMs = nowMs;
    try {
      const json = await fetchJson(issUrl, fetchImpl, 4500);
      const data = parseIssWhereTheIss(json);
      issCache = { status: 'ok', data, fetchedAt: iso, lastAttemptMs: nowMs, error: null };
      return;
    } catch {
      // Yedek ISS kaynağı dene
    }
    try {
      const json = await fetchJson(issFallbackUrl, fetchImpl, 4500);
      const data = parseIssOpenNotify(json);
      issCache = { status: 'ok', data, fetchedAt: iso, lastAttemptMs: nowMs, error: null };
    } catch (err) {
      issCache = {
        ...issCache,
        status: issCache.data ? 'stale' : 'offline',
        lastAttemptMs: nowMs,
        error: err?.message || 'ISS verisi alınamadı',
      };
    }
  }

  function snapshot(nowIso) {
    const statuses = [aircraftCache.status, quakesCache.status, issCache.status];
    const okCount = statuses.filter((s) => s === 'ok').length;
    const anyLiveOrStale = statuses.some((s) => s === 'ok' || s === 'stale');
    const overallStatus = okCount === 3 ? 'ok' : anyLiveOrStale ? 'partial' : 'offline';

    return {
      status: overallStatus,
      offline: !anyLiveOrStale,
      fetchedAt: nowIso,
      center: NOTTINGHAM,
      aircraft: {
        status: aircraftCache.status,
        fetchedAt: aircraftCache.fetchedAt,
        count: aircraftCache.items.length,
        error: aircraftCache.error,
        source: 'OpenSky Network',
        items: aircraftCache.items,
      },
      earthquakes: {
        status: quakesCache.status,
        fetchedAt: quakesCache.fetchedAt,
        count: quakesCache.items.length,
        error: quakesCache.error,
        source: 'USGS (M2.5+, 24sa)',
        items: quakesCache.items,
      },
      iss: {
        status: issCache.status,
        fetchedAt: issCache.fetchedAt,
        error: issCache.error,
        data: issCache.data,
      },
    };
  }

  async function getLiveWorld({ force = false } = {}) {
    const nowMs = nowFn();
    const iso = new Date(nowMs).toISOString();

    const needAircraft = force || aircraftCache.lastAttemptMs === 0 || nowMs - aircraftCache.lastAttemptMs >= refreshMs;
    const needQuakes = force || quakesCache.lastAttemptMs === 0 || nowMs - quakesCache.lastAttemptMs >= refreshMs;
    const needIss = force || issCache.lastAttemptMs === 0 || nowMs - issCache.lastAttemptMs >= issRefreshMs;

    if (!needAircraft && !needQuakes && !needIss) {
      return snapshot(iso);
    }

    if (!inFlight) {
      const jobs = [];
      if (needAircraft) jobs.push(refreshAircraft(nowMs, iso));
      if (needQuakes) jobs.push(refreshQuakes(nowMs, iso));
      if (needIss) jobs.push(refreshIss(nowMs, iso));
      inFlight = Promise.allSettled(jobs).finally(() => {
        inFlight = null;
      });
    }
    await inFlight;
    return snapshot(new Date(nowFn()).toISOString());
  }

  return { getLiveWorld };
}

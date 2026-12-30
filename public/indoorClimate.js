export const DEFAULT_INDOOR_SENSOR_ID = 'bambulab-humidity';
export const INDOOR_STALE_MS = 75 * 60 * 1000;

function isFiniteNum(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

/**
 * Lists all climate sensors exposed by /api/home (Indoor Sensor plus any
 * future Zigbee / Home Assistant room sensors) so Settings can pick between them.
 */
export function listAvailableClimateSensors(homePayload) {
  const devices = Array.isArray(homePayload?.devices) ? homePayload.devices : [];
  const out = [];
  for (const dev of devices) {
    if (!dev || typeof dev !== 'object') continue;
    if (dev.id === 'bambulab-humidity' || dev.sensor) {
      out.push({
        id: dev.id,
        name: dev.name || dev.id,
        adapterState: dev.adapterState || 'unknown',
        connected: Boolean(dev.connected),
      });
    } else if (dev.id === 'zigbee-climate' && Array.isArray(dev.sensors) && dev.sensors.length > 0) {
      for (const s of dev.sensors) {
        if (!s || (!isFiniteNum(s.temperatureC) && !isFiniteNum(s.humidityPercent))) continue;
        const sid = `zigbee:${s.id || s.name || 'sensor'}`;
        out.push({
          id: sid,
          name: s.name || 'Zigbee Sensor',
          adapterState: dev.adapterState || 'live',
          connected: Boolean(dev.connected),
        });
      }
    }
  }
  if (!out.some((x) => x.id === DEFAULT_INDOOR_SENSOR_ID)) {
    out.unshift({
      id: DEFAULT_INDOOR_SENSOR_ID,
      name: 'Indoor Sensor',
      adapterState: 'unknown',
      connected: false,
    });
  }
  return out;
}

/**
 * Extracts a normalized, honest reading for the chosen indoor climate sensor.
 * Never fabricates measurements.
 */
export function resolveIndoorReading(homePayload, { sensorId = DEFAULT_INDOOR_SENSOR_ID, nowMs = Date.now() } = {}) {
  const devices = Array.isArray(homePayload?.devices) ? homePayload.devices : [];
  const chosenId = typeof sensorId === 'string' && sensorId.trim() ? sensorId.trim() : DEFAULT_INDOOR_SENSOR_ID;

  let dev = null;
  let sensor = null;
  let history24h = [];
  let stats24h = { minTempC: null, maxTempC: null, minHumidity: null, maxHumidity: null, sampleCount: 0 };

  if (chosenId.startsWith('zigbee:')) {
    const zDev = devices.find((d) => d?.id === 'zigbee-climate');
    const subId = chosenId.slice('zigbee:'.length);
    const zSensor = Array.isArray(zDev?.sensors)
      ? zDev.sensors.find((s) => (s.id || s.name) === subId)
      : null;
    if (zDev && zSensor) {
      dev = { ...zDev, id: chosenId, name: zSensor.name || zDev.name };
      sensor = {
        temperatureC: isFiniteNum(zSensor.temperatureC) ? zSensor.temperatureC : null,
        humidityPercent: isFiniteNum(zSensor.humidityPercent) ? zSensor.humidityPercent : null,
        batteryPercent: isFiniteNum(zSensor.batteryPercent) ? zSensor.batteryPercent : null,
        batteryState: null,
        observedAt: zSensor.observedAt || zDev.observedAt || null,
      };
    }
  }

  if (!dev) {
    dev = devices.find((d) => d?.id === chosenId) || devices.find((d) => d?.id === DEFAULT_INDOOR_SENSOR_ID) || null;
    if (dev) {
      sensor = dev.sensor && typeof dev.sensor === 'object' ? dev.sensor : null;
      history24h = Array.isArray(dev.history24h) ? dev.history24h : [];
      stats24h = dev.stats24h && typeof dev.stats24h === 'object' ? { ...dev.stats24h } : stats24h;
    }
  }

  const temperatureC = isFiniteNum(sensor?.temperatureC) ? sensor.temperatureC : null;
  const humidityPercent = isFiniteNum(sensor?.humidityPercent) ? sensor.humidityPercent : null;
  const batteryPercent = isFiniteNum(sensor?.batteryPercent) ? sensor.batteryPercent : null;
  const batteryState = typeof sensor?.batteryState === 'string' ? sensor.batteryState : null;
  const observedAt = typeof sensor?.observedAt === 'string'
    ? sensor.observedAt
    : (typeof dev?.observedAt === 'string' ? dev.observedAt : null);
  const observedMs = observedAt ? Date.parse(observedAt) : NaN;
  const ageMs = Number.isFinite(observedMs) ? Math.max(0, nowMs - observedMs) : null;

  const tempPts = history24h.map((p) => p.temperatureC).filter(isFiniteNum);
  const humPts = history24h.map((p) => p.humidityPercent).filter(isFiniteNum);
  if (temperatureC !== null) tempPts.push(temperatureC);
  if (humidityPercent !== null) humPts.push(humidityPercent);

  const normalizedStats = {
    minTempC: isFiniteNum(stats24h.minTempC) ? stats24h.minTempC : (tempPts.length ? Math.min(...tempPts) : null),
    maxTempC: isFiniteNum(stats24h.maxTempC) ? stats24h.maxTempC : (tempPts.length ? Math.max(...tempPts) : null),
    minHumidity: isFiniteNum(stats24h.minHumidity) ? stats24h.minHumidity : (humPts.length ? Math.min(...humPts) : null),
    maxHumidity: isFiniteNum(stats24h.maxHumidity) ? stats24h.maxHumidity : (humPts.length ? Math.max(...humPts) : null),
    sampleCount: isFiniteNum(stats24h.sampleCount) ? stats24h.sampleCount : history24h.length,
  };

  const hasData = temperatureC !== null || humidityPercent !== null;
  const adapterState = dev?.adapterState || (hasData ? 'live' : 'unavailable');
  const isStale = hasData && (
    adapterState === 'stale' ||
    dev?.online === false ||
    (ageMs !== null && ageMs > INDOOR_STALE_MS)
  );

  return {
    id: dev?.id || chosenId,
    name: dev?.name || 'Indoor Sensor',
    adapterState,
    connected: Boolean(dev?.connected),
    online: typeof dev?.online === 'boolean' ? dev.online : null,
    hasData,
    isStale,
    temperatureC,
    humidityPercent,
    batteryPercent,
    batteryState,
    observedAt,
    ageMs,
    history24h,
    stats24h: normalizedStats,
  };
}

export function convertTemp(tempC, units = 'metric') {
  if (!isFiniteNum(tempC)) return null;
  return units === 'imperial' ? (tempC * 9) / 5 + 32 : tempC;
}

export function formatIndoorTemp(tempC, units = 'metric', { decimals = 1, showUnit = false } = {}) {
  const val = convertTemp(tempC, units);
  if (val === null) return '—';
  const num = decimals > 0 ? val.toFixed(decimals) : String(Math.round(val));
  return showUnit ? `${num}°${units === 'imperial' ? 'F' : 'C'}` : `${num}°`;
}

export function formatIndoorHumidity(humidityPercent, lang = 'en') {
  if (!isFiniteNum(humidityPercent)) return '—';
  const rounded = Math.round(humidityPercent);
  return lang === 'tr' ? `%${rounded}` : `${rounded}%`;
}

export function getIndoorDisplayLabel(customLabel, lang = 'en') {
  const cleaned = typeof customLabel === 'string' ? customLabel.trim() : '';
  if (cleaned) return cleaned.slice(0, 28);
  return lang === 'tr' ? 'İç ortam' : 'Indoor';
}

export function formatLiteraryEnvSummary({
  outdoorTempC = null,
  indoorReading = null,
  units = 'metric',
  lang = 'en',
  indoorLabel = '',
  showIndoorTemp = true,
  showIndoorHumidity = true,
} = {}) {
  const parts = [];
  const outLabel = lang === 'tr' ? 'Dış ortam' : 'Outdoor';
  const inLabel = getIndoorDisplayLabel(indoorLabel, lang);

  if (isFiniteNum(outdoorTempC)) {
    const outVal = formatIndoorTemp(outdoorTempC, units, { decimals: 0, showUnit: false });
    parts.push(`${outLabel} ${outVal}`);
  }

  if (indoorReading?.hasData) {
    if (showIndoorTemp && isFiniteNum(indoorReading.temperatureC)) {
      const inVal = formatIndoorTemp(indoorReading.temperatureC, units, { decimals: 1, showUnit: false });
      parts.push(`${inLabel} ${inVal}`);
    }
    if (showIndoorHumidity && isFiniteNum(indoorReading.humidityPercent)) {
      const humStr = formatIndoorHumidity(indoorReading.humidityPercent, lang);
      parts.push(lang === 'tr' ? `${humStr} nem` : `${humStr} humidity`);
    }
  }

  return parts.join('  ·  ');
}

/**
 * Generates an inline SVG 24-hour trend chart for real sensor points.
 * Returns null if fewer than 2 real points exist for the given metric key.
 */
export function buildIndoorGraphSvg(history24h, {
  key = 'temperatureC',
  units = 'metric',
  stroke = '#38bdf8',
  fillId = 'indoor-grad',
  width = 360,
  height = 96,
} = {}) {
  const rawPts = Array.isArray(history24h) ? history24h : [];
  const pts = [];
  for (const p of rawPts) {
    if (!p || !isFiniteNum(p[key])) continue;
    const ms = Date.parse(p.t);
    if (!Number.isFinite(ms)) continue;
    const v = key === 'temperatureC' ? convertTemp(p[key], units) : p[key];
    pts.push({ ms, v });
  }
  if (pts.length < 2) return null;

  const padX = 8;
  const padY = 10;
  const plotW = width - padX * 2;
  const plotH = height - padY * 2;
  const minT = pts[0].ms;
  const maxT = pts[pts.length - 1].ms;
  const spanT = Math.max(1, maxT - minT);

  const vals = pts.map((p) => p.v);
  let minV = Math.min(...vals);
  let maxV = Math.max(...vals);
  if (maxV - minV < 1) {
    minV -= 1;
    maxV += 1;
  } else {
    const pad = (maxV - minV) * 0.14;
    minV -= pad;
    maxV += pad;
  }

  const coords = pts.map((p, i) => {
    const x = pts.length === 1 || maxT === minT
      ? padX + (i / Math.max(1, pts.length - 1)) * plotW
      : padX + ((p.ms - minT) / spanT) * plotW;
    const y = padY + plotH - ((p.v - minV) / (maxV - minV)) * plotH;
    return [Number(x.toFixed(1)), Number(y.toFixed(1))];
  });

  const lineD = coords.map((c, i) => `${i === 0 ? 'M' : 'L'}${c[0]} ${c[1]}`).join(' ');
  const last = coords[coords.length - 1];
  const first = coords[0];
  const areaD = `${lineD} L${last[0]} ${(padY + plotH).toFixed(1)} L${first[0]} ${(padY + plotH).toFixed(1)} Z`;

  return `<svg class="indoor-graph-svg" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" aria-hidden="true">
    <defs>
      <linearGradient id="${fillId}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${stroke}" stop-opacity="0.32"/>
        <stop offset="100%" stop-color="${stroke}" stop-opacity="0.0"/>
      </linearGradient>
    </defs>
    <path d="${areaD}" fill="url(#${fillId})"/>
    <path d="${lineD}" fill="none" stroke="${stroke}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="${last[0]}" cy="${last[1]}" r="3.8" fill="${stroke}" stroke="rgba(15,23,42,0.85)" stroke-width="1.5"/>
  </svg>`;
}

import crypto from 'node:crypto';
import fs from 'node:fs';
import tls from 'node:tls';
import { isPrivateIpv4, isPrivateRemoteAddress, USER_AGENT } from '../../config.js';
import { sanitizePlainText } from '../feedParser.js';

const BAMBU_STATE_MAP = new Map([
  ['RUNNING', 'Baskıda'],
  ['PREPARE', 'Hazırlanıyor'],
  ['PAUSE', 'Duraklatıldı'],
  ['FINISH', 'Tamamlandı'],
  ['FAILED', 'Hata'],
  ['IDLE', 'Beklemede'],
  ['SLICING', 'Dilimleniyor'],
]);

function numOrNull(v) {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

export function isPrivateHttpUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return null;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    if (host === 'localhost') {
      return parsed.toString();
    }
    if (isPrivateRemoteAddress(host) || isPrivateIpv4(host)) {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function normalizeBambuState(rawState) {
  const code = typeof rawState === 'string' ? rawState.trim().toUpperCase() : 'UNKNOWN';
  return {
    state: code,
    stateLabel: BAMBU_STATE_MAP.get(code) || 'Bilinmiyor',
  };
}

export function mapCanonicalBambuState(rawState, { nozzleTarget = null, bedTarget = null, nozzleTemp = null, bedTemp = null } = {}) {
  const code = typeof rawState === 'string' ? rawState.trim().toUpperCase() : 'UNKNOWN';
  if (code === 'RUNNING') return 'PRINTING';
  if (code === 'PREPARE' || code === 'SLICING') {
    const heating = (nozzleTarget !== null && nozzleTarget > 35 && (nozzleTemp === null || nozzleTemp < nozzleTarget - 5))
      || (bedTarget !== null && bedTarget > 35 && (bedTemp === null || bedTemp < bedTarget - 4));
    return heating ? 'HEATING' : 'PREPARING';
  }
  if (code === 'PAUSE') return 'PAUSED';
  if (code === 'FINISH') return 'FINISHED';
  if (code === 'FAILED') return 'FAILED';
  if (code === 'IDLE') return 'IDLE';
  if (code === 'OFFLINE') return 'OFFLINE';
  return 'UNKNOWN';
}

function extractFilamentInfo(src) {
  const tray = src?.vt_tray && typeof src.vt_tray === 'object' ? src.vt_tray : null;
  if (tray && typeof tray.tray_type === 'string' && tray.tray_type.trim()) {
    const colorRaw = typeof tray.tray_color === 'string' && /^[0-9a-fA-F]{6,8}$/.test(tray.tray_color.trim())
      ? `#${tray.tray_color.trim().slice(0, 6)}`
      : null;
    return {
      type: sanitizePlainText(tray.tray_type.trim(), 24),
      color: colorRaw,
    };
  }
  if (src?.filament && typeof src.filament === 'object' && typeof src.filament.type === 'string' && src.filament.type.trim()) {
    return {
      type: sanitizePlainText(src.filament.type.trim(), 24),
      color: typeof src.filament.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(src.filament.color) ? src.filament.color : null,
    };
  }
  return null;
}

function detectExplicitFilamentRunout(src, printError) {
  if (typeof src?.filament_runout === 'boolean') return src.filament_runout;
  if (typeof src?.filamentRunout === 'boolean') return src.filamentRunout;
  // Known Bambu explicit filament runout print_error codes (0x0700 / HMS 0x0700_0001 style)
  if (typeof printError === 'number' && (printError === 0x07008001 || printError === 0x07018001 || printError === 0x03004002)) {
    return true;
  }
  const hms = Array.isArray(src?.hms) ? src.hms : [];
  for (const item of hms) {
    const attr = Number(item?.attr);
    if (Number.isFinite(attr) && (attr >>> 16) === 0x0700) {
      const code = Number(item?.code);
      if (code === 0x0001 || code === 0x8001) return true;
    }
  }
  return null;
}

export function parseBambuReport(payload, observedAtIso = new Date().toISOString()) {
  const src = payload && typeof payload === 'object' ? (payload.print || payload) : null;
  if (!src || typeof src !== 'object') {
    throw new Error('Bambu telemetri nesnesi geçersiz');
  }

  const rawPct = numOrNull(src.mc_percent ?? src.progressPercent);
  const progressPercent = rawPct !== null ? Math.max(0, Math.min(100, Math.round(rawPct))) : null;
  const remainingMinutes = numOrNull(src.mc_remaining_time ?? src.remainingMinutes);
  const nozzleTemp = numOrNull(src.nozzle_temper ?? src.nozzleTemp);
  const nozzleTargetTemp = numOrNull(src.nozzle_target_temper ?? src.nozzleTargetTemp);
  const bedTemp = numOrNull(src.bed_temper ?? src.bedTemp);
  const bedTargetTemp = numOrNull(src.bed_target_temper ?? src.bedTargetTemp);
  const layer = numOrNull(src.layer_num ?? src.layer);
  const totalLayers = numOrNull(src.total_layer_num ?? src.totalLayers);
  const { state, stateLabel } = normalizeBambuState(src.gcode_state ?? src.state);
  const canonicalState = mapCanonicalBambuState(src.gcode_state ?? src.state, {
    nozzleTarget: nozzleTargetTemp,
    bedTarget: bedTargetTemp,
    nozzleTemp,
    bedTemp,
  });
  const rawName = src.subtask_name ?? src.jobName ?? '';
  const jobName = sanitizePlainText(String(rawName), 80) || null;
  const rawJobId = src.subtask_id ?? src.task_id ?? src.gcode_file ?? src.jobId ?? '';
  const jobIdClean = sanitizePlainText(String(rawJobId), 80);
  const jobId = jobIdClean && jobIdClean !== '0' ? jobIdClean : (jobName ? `job:${jobName}` : null);
  const printError = numOrNull(src.print_error ?? src.printError);
  const filament = extractFilamentInfo(src);
  const filamentRunout = detectExplicitFilamentRunout(src, printError);

  return {
    progressPercent,
    remainingMinutes: remainingMinutes !== null ? Math.max(0, Math.round(remainingMinutes)) : null,
    nozzleTemp: nozzleTemp !== null ? Number(nozzleTemp.toFixed(1)) : null,
    nozzleTargetTemp: nozzleTargetTemp !== null ? Number(nozzleTargetTemp.toFixed(1)) : null,
    bedTemp: bedTemp !== null ? Number(bedTemp.toFixed(1)) : null,
    bedTargetTemp: bedTargetTemp !== null ? Number(bedTargetTemp.toFixed(1)) : null,
    state,
    canonicalState,
    stateLabel,
    layer: layer !== null ? Math.max(0, Math.round(layer)) : null,
    totalLayers: totalLayers !== null ? Math.max(0, Math.round(totalLayers)) : null,
    jobId,
    jobName,
    printError: printError !== null ? Math.round(printError) : null,
    filament,
    filamentRunout,
    observedAt: typeof src.updatedAt === 'string' && src.updatedAt ? src.updatedAt : observedAtIso,
  };
}

export function parseBambuHttpPayload(json, observedAtIso = new Date().toISOString()) {
  return parseBambuReport(json, observedAtIso);
}

/* Minimal, strictly read-only MQTT 3.1.1 helpers (NO PUBLISH/CONTROL encoder) */
function encodeMqttString(str) {
  const buf = Buffer.from(str, 'utf8');
  const out = Buffer.allocUnsafe(2 + buf.length);
  out.writeUInt16BE(buf.length, 0);
  buf.copy(out, 2);
  return out;
}

function encodeRemainingLength(length) {
  const bytes = [];
  let x = length;
  do {
    let encoded = x % 128;
    x = Math.floor(x / 128);
    if (x > 0) encoded |= 128;
    bytes.push(encoded);
  } while (x > 0);
  return Buffer.from(bytes);
}

export function encodeMqttConnect({ clientId, username = 'bblp', password = '', keepAliveSec = 30 }) {
  const protocolName = encodeMqttString('MQTT');
  const headerRest = Buffer.from([0x04, 0xc2, (keepAliveSec >> 8) & 0xff, keepAliveSec & 0xff]);
  const payload = Buffer.concat([
    encodeMqttString(clientId),
    encodeMqttString(username),
    encodeMqttString(password),
  ]);
  const body = Buffer.concat([protocolName, headerRest, payload]);
  return Buffer.concat([Buffer.from([0x10]), encodeRemainingLength(body.length), body]);
}

export function encodeMqttSubscribe({ packetId = 1, topicFilter }) {
  if (!/^device\/[A-Za-z0-9_-]{4,40}\/report$/.test(topicFilter)) {
    throw new Error('Salt okunur kısıt: yalnızca device/<SERIAL>/report konusuna abone olunabilir');
  }
  const idBuf = Buffer.allocUnsafe(2);
  idBuf.writeUInt16BE(packetId & 0xffff, 0);
  const body = Buffer.concat([idBuf, encodeMqttString(topicFilter), Buffer.from([0x00])]);
  return Buffer.concat([Buffer.from([0x82]), encodeRemainingLength(body.length), body]);
}

export function encodeMqttPingreq() {
  return Buffer.from([0xc0, 0x00]);
}

export function decodeMqttPackets(buffer) {
  const packets = [];
  let offset = 0;

  while (offset + 2 <= buffer.length) {
    const header = buffer[offset];
    const type = (header >> 4) & 0x0f;
    const qos = (header >> 1) & 0x03;

    let multiplier = 1;
    let remainingLength = 0;
    let idx = offset + 1;
    let encodedByte;
    let completeHeader = false;

    while (idx < buffer.length) {
      encodedByte = buffer[idx++];
      remainingLength += (encodedByte & 0x7f) * multiplier;
      if ((encodedByte & 0x80) === 0) {
        completeHeader = true;
        break;
      }
      multiplier *= 128;
      if (multiplier > 128 * 128 * 128) {
        return { packets, remainder: Buffer.alloc(0) };
      }
    }

    if (!completeHeader || idx + remainingLength > buffer.length) break;

    const payload = buffer.subarray(idx, idx + remainingLength);
    if (type === 2 && payload.length >= 2) {
      packets.push({ type: 'CONNACK', returnCode: payload[1] });
    } else if (type === 13) {
      packets.push({ type: 'PINGRESP' });
    } else if (type === 9) {
      packets.push({ type: 'SUBACK' });
    } else if (type === 3 && payload.length >= 2) {
      const topicLen = payload.readUInt16BE(0);
      if (2 + topicLen <= payload.length) {
        const topic = payload.subarray(2, 2 + topicLen).toString('utf8');
        let bodyStart = 2 + topicLen;
        if (qos > 0) bodyStart += 2;
        const message = bodyStart <= payload.length ? payload.subarray(bodyStart).toString('utf8') : '';
        packets.push({ type: 'PUBLISH', topic, payload: message });
      }
    }
    offset = idx + remainingLength;
  }

  return { packets, remainder: buffer.subarray(offset) };
}

export function normalizeSha256Fingerprint(raw) {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/[:\s-]/g, '').toUpperCase();
  if (!/^[0-9A-F]{64}$/.test(cleaned)) return null;
  return cleaned.match(/.{2}/g).join(':');
}

export function verifyPeerCertificateFingerprint(cert, expectedCanonical) {
  const expected = normalizeSha256Fingerprint(expectedCanonical);
  const actual = normalizeSha256Fingerprint(cert?.fingerprint256 || '');
  if (!expected || !actual) return false;
  const a = Buffer.from(actual, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function parseBambuEnvText(text) {
  const out = {};
  if (typeof text !== 'string' || !text) return out;
  const allowed = new Set([
    'BAMBU_HOST',
    'BAMBU_PORT',
    'BAMBU_SERIAL',
    'BAMBU_ACCESS_CODE',
    'BAMBU_TLS_FINGERPRINT_SHA256',
    'BAMBU_TLS_CA_PATH',
    'BAMBU_TLS_INSECURE',
  ]);
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    if (!allowed.has(key)) continue;
    let val = line.slice(eqIdx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    out[key] = val;
  }
  return out;
}

export function createBambuAdapter(options = {}) {
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const nowFn = options.nowFn || (() => Date.now());
  const statusUrl = isPrivateHttpUrl(options.statusUrl ?? process.env.BAMBU_STATUS_URL ?? '');
  const rawStatusUrl = (options.statusUrl ?? process.env.BAMBU_STATUS_URL ?? '').trim();
  const bearerToken = (options.bearerToken ?? process.env.BAMBU_BEARER_TOKEN ?? '').trim();
  const configFile = (options.configFile ?? process.env.BAMBU_CONFIG_FILE ?? '').trim();

  const hasExplicitMqtt = Boolean(
    options.host !== undefined ||
      options.serial !== undefined ||
      options.accessCode !== undefined ||
      process.env.BAMBU_HOST ||
      process.env.BAMBU_SERIAL ||
      process.env.BAMBU_ACCESS_CODE
  );

  let mqttHost = '';
  let mqttPort = 8883;
  let mqttSerial = '';
  let mqttAccessCode = '';
  let tlsInsecure = false;
  let tlsCaPath = '';
  let tlsFingerprintSha256 = null;
  let hasMqttMode = false;
  let lastConfigMtimeMs = -1;
  let lastConfigKey = '';

  const hasHttpMode = Boolean(rawStatusUrl);

  let lastTelemetry = null;
  let lastSuccessMs = 0;
  let lastError = null;
  let socket = null;
  let pingTimer = null;
  let reconnectTimer = null;
  let closed = false;
  let rxBuffer = Buffer.alloc(0);
  let lastHttpAttemptMs = 0;
  let backoffMs = 5_000;

  function applyConfigValues(cfg) {
    const nextHost = (cfg.host ?? '').trim();
    const nextPort = Number(cfg.port ?? 8883);
    const nextSerial = (cfg.serial ?? '').trim();
    const nextAccessCode = (cfg.accessCode ?? '').trim();
    const nextTlsInsecure = cfg.tlsInsecure === '1';
    const nextTlsCaPath = (cfg.tlsCaPath ?? '').trim();
    const nextFingerprint = normalizeSha256Fingerprint(cfg.tlsFingerprintSha256 ?? '');

    const keyHash = crypto
      .createHash('sha256')
      .update(
        JSON.stringify([
          nextHost,
          nextPort,
          nextSerial,
          nextAccessCode,
          nextTlsInsecure,
          nextTlsCaPath,
          nextFingerprint,
        ])
      )
      .digest('hex');

    if (keyHash === lastConfigKey) return false;

    const changed = lastConfigKey !== '';
    lastConfigKey = keyHash;
    mqttHost = nextHost;
    mqttPort = Number.isInteger(nextPort) && nextPort > 0 && nextPort <= 65535 ? nextPort : 8883;
    mqttSerial = nextSerial;
    mqttAccessCode = nextAccessCode;
    tlsInsecure = nextTlsInsecure;
    tlsCaPath = nextTlsCaPath;
    tlsFingerprintSha256 = nextFingerprint;
    hasMqttMode = Boolean(mqttHost && mqttSerial && mqttAccessCode);

    if (changed) {
      resetMqttConnection();
      lastTelemetry = null;
      lastSuccessMs = 0;
      lastError = null;
      backoffMs = 5_000;
    }
    return true;
  }

  function resetMqttConnection() {
    clearInterval(pingTimer);
    clearTimeout(reconnectTimer);
    pingTimer = null;
    reconnectTimer = null;
    if (socket) {
      const s = socket;
      socket = null;
      s.destroy();
    }
  }

  function reloadConfigFileIfNeeded() {
    if (!configFile || hasExplicitMqtt) return;
    let mtimeMs = -2;
    try {
      const stat = fs.statSync(configFile);
      if (stat.isFile()) mtimeMs = stat.mtimeMs;
    } catch {
      mtimeMs = -2;
    }
    if (mtimeMs === lastConfigMtimeMs) return;
    lastConfigMtimeMs = mtimeMs;
    if (mtimeMs === -2) {
      applyConfigValues({});
      return;
    }
    try {
      const raw = fs.readFileSync(configFile, 'utf8');
      const env = parseBambuEnvText(raw);
      applyConfigValues({
        host: env.BAMBU_HOST,
        port: env.BAMBU_PORT,
        serial: env.BAMBU_SERIAL,
        accessCode: env.BAMBU_ACCESS_CODE,
        tlsFingerprintSha256: env.BAMBU_TLS_FINGERPRINT_SHA256,
        tlsCaPath: env.BAMBU_TLS_CA_PATH,
        tlsInsecure: env.BAMBU_TLS_INSECURE,
      });
    } catch {
      applyConfigValues({});
      lastError = 'Bambu yapılandırma dosyası okunamadı.';
    }
  }

  if (hasExplicitMqtt) {
    applyConfigValues({
      host: options.host ?? process.env.BAMBU_HOST ?? '',
      port: options.port ?? process.env.BAMBU_PORT ?? 8883,
      serial: options.serial ?? process.env.BAMBU_SERIAL ?? '',
      accessCode: options.accessCode ?? process.env.BAMBU_ACCESS_CODE ?? '',
      tlsFingerprintSha256: options.tlsFingerprintSha256 ?? process.env.BAMBU_TLS_FINGERPRINT_SHA256 ?? '',
      tlsCaPath: options.tlsCaPath ?? process.env.BAMBU_TLS_CA_PATH ?? '',
      tlsInsecure: options.tlsInsecure ?? process.env.BAMBU_TLS_INSECURE ?? '0',
    });
  } else {
    reloadConfigFileIfNeeded();
  }

  function mergeTelemetry(next) {
    if (!lastTelemetry) {
      lastTelemetry = next;
      return;
    }
    const isNewJob = Boolean(next.jobId && lastTelemetry.jobId && next.jobId !== lastTelemetry.jobId);
    const merged = isNewJob
      ? {
          nozzleTemp: lastTelemetry.nozzleTemp,
          nozzleTargetTemp: lastTelemetry.nozzleTargetTemp,
          bedTemp: lastTelemetry.bedTemp,
          bedTargetTemp: lastTelemetry.bedTargetTemp,
          filament: lastTelemetry.filament,
          ...next,
        }
      : { ...lastTelemetry };

    if (!isNewJob) {
      for (const [k, v] of Object.entries(next)) {
        if (v !== null && v !== undefined) {
          if ((k === 'state' || k === 'canonicalState') && v === 'UNKNOWN' && lastTelemetry[k] && lastTelemetry[k] !== 'UNKNOWN') continue;
          if (k === 'stateLabel' && v === 'Bilinmiyor' && lastTelemetry.stateLabel !== 'Bilinmiyor') continue;
          merged[k] = v;
        }
      }
    }
    // Re-evaluate canonical state using merged temps so partial heating reports stay accurate
    if (merged.state && merged.state !== 'UNKNOWN') {
      merged.canonicalState = mapCanonicalBambuState(merged.state, {
        nozzleTarget: merged.nozzleTargetTemp,
        bedTarget: merged.bedTargetTemp,
        nozzleTemp: merged.nozzleTemp,
        bedTemp: merged.bedTemp,
      });
    }
    lastTelemetry = merged;
  }

  function startMqttSubscriber() {
    if (closed || socket || !hasMqttMode) return;
    if (!isPrivateIpv4(mqttHost) && !isPrivateRemoteAddress(mqttHost)) {
      lastError = 'Güvenlik kısıtlaması: BAMBU_HOST yalnızca özel yerel ağ IP adresi olabilir.';
      return;
    }
    if (!/^[A-Za-z0-9_-]{4,40}$/.test(mqttSerial)) {
      lastError = 'Geçersiz BAMBU_SERIAL formatı.';
      return;
    }

    const usePinning = Boolean(!tlsCaPath && tlsFingerprintSha256);
    const tlsOpts = {
      host: mqttHost,
      port: Number.isInteger(mqttPort) && mqttPort > 0 && mqttPort <= 65535 ? mqttPort : 8883,
      rejectUnauthorized: usePinning ? false : !tlsInsecure,
    };
    if (tlsCaPath) {
      try {
        tlsOpts.ca = fs.readFileSync(tlsCaPath);
        tlsOpts.rejectUnauthorized = true;
      } catch {
        lastError = 'BAMBU_TLS_CA_PATH okunamadı.';
        return;
      }
    }

    rxBuffer = Buffer.alloc(0);
    let sock;
    try {
      sock = tls.connect(tlsOpts);
    } catch {
      lastError = 'Bambu MQTT TLS bağlantısı başlatılamadı.';
      scheduleReconnect();
      return;
    }
    socket = sock;

    sock.on('secureConnect', () => {
      if (closed || socket !== sock) {
        sock.destroy();
        return;
      }
      if (usePinning) {
        const peerCert = typeof sock.getPeerCertificate === 'function' ? sock.getPeerCertificate(false) : null;
        if (!verifyPeerCertificateFingerprint(peerCert, tlsFingerprintSha256)) {
          lastError = 'Bambu TLS sertifika parmak izi doğrulaması başarısız.';
          sock.destroy();
          return;
        }
      }
      const connectPkt = encodeMqttConnect({
        clientId: `nottinghamlive-${Math.floor(Math.random() * 100000)}`,
        username: 'bblp',
        password: mqttAccessCode,
        keepAliveSec: 30,
      });
      sock.write(connectPkt);
      clearInterval(pingTimer);
      pingTimer = setInterval(() => {
        if (socket && !socket.destroyed) socket.write(encodeMqttPingreq());
      }, 25_000);
      if (pingTimer.unref) pingTimer.unref();
    });

    sock.on('data', (chunk) => {
      rxBuffer = Buffer.concat([rxBuffer, chunk]);
      const { packets, remainder } = decodeMqttPackets(rxBuffer);
      rxBuffer = remainder;
      for (const pkt of packets) {
        if (pkt.type === 'CONNACK') {
          if (pkt.returnCode === 0) {
            backoffMs = 5_000;
            lastError = null;
            sock.write(encodeMqttSubscribe({ packetId: 1, topicFilter: `device/${mqttSerial}/report` }));
          } else {
            lastError = `Bambu MQTT kimlik/bağlantı reddi (kod ${pkt.returnCode}).`;
            sock.destroy();
          }
        } else if (pkt.type === 'PUBLISH' && pkt.topic === `device/${mqttSerial}/report`) {
          try {
            const parsed = parseBambuReport(JSON.parse(pkt.payload), new Date(nowFn()).toISOString());
            mergeTelemetry(parsed);
            lastSuccessMs = nowFn();
            lastError = null;
          } catch {
            // Kısmi/beklenmedik rapor çerçevesini sessizce atla
          }
        }
      }
    });

    sock.on('error', () => {
      lastError = 'Bambu MQTT bağlantısı kurulamadı (adres, port veya TLS doğrulamasını kontrol edin).';
    });

    sock.on('close', () => {
      if (socket !== sock) return;
      clearInterval(pingTimer);
      pingTimer = null;
      socket = null;
      if (!closed) scheduleReconnect();
    });
  }

  function scheduleReconnect() {
    if (closed || reconnectTimer) return;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      startMqttSubscriber();
    }, backoffMs);
    if (reconnectTimer.unref) reconnectTimer.unref();
    backoffMs = Math.min(60_000, backoffMs * 2);
  }

  async function pollHttp() {
    const nowMs = nowFn();
    if (nowMs - lastHttpAttemptMs < 15_000 && lastHttpAttemptMs > 0) return;
    lastHttpAttemptMs = nowMs;

    if (!statusUrl) {
      lastError = 'Güvenlik kısıtlaması: BAMBU_STATUS_URL yalnızca özel ev ağı / loopback olabilir.';
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const headers = { 'User-Agent': USER_AGENT, Accept: 'application/json' };
      if (bearerToken) headers.Authorization = `Bearer ${bearerToken}`;
      const res = await fetchImpl(statusUrl, { signal: controller.signal, headers });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      const parsed = parseBambuHttpPayload(json, new Date(nowMs).toISOString());
      mergeTelemetry(parsed);
      lastSuccessMs = nowMs;
      lastError = null;
    } catch (err) {
      lastError = `Bambu köprüsü yanıt vermedi (${err?.message || 'bağlantı hatası'}).`;
    } finally {
      clearTimeout(timer);
    }
  }

  async function getStatus() {
    reloadConfigFileIfNeeded();
    if (!hasHttpMode && !hasMqttMode) {
      return {
        id: 'bambu-a1',
        name: 'Bambu Lab A1',
        connected: false,
        status: 'unconfigured',
        adapterState: 'ready_unconfigured',
        readOnly: true,
        mode: null,
        telemetry: null,
        message: 'Salt okunur Bambu A1 adaptörü kurulu ve hazır; canlı bağlantı için yapılandırma bekleniyor.',
        requiredConfig: ['BAMBU_HOST', 'BAMBU_SERIAL', 'BAMBU_ACCESS_CODE'],
        altConfig: ['BAMBU_STATUS_URL'],
        missingStep:
          'sunucu ortamında BAMBU_HOST, BAMBU_SERIAL ve BAMBU_ACCESS_CODE (veya salt okunur BAMBU_STATUS_URL) tanımlanmalı.',
      };
    }

    if (hasHttpMode) {
      await pollHttp();
    } else if (hasMqttMode && !socket && !reconnectTimer) {
      startMqttSubscriber();
    }

    const nowMs = nowFn();
    const ageMs = lastSuccessMs > 0 ? nowMs - lastSuccessMs : Number.POSITIVE_INFINITY;
    const isFresh = lastTelemetry !== null && ageMs < 3 * 60 * 1000;
    const isStale = lastTelemetry !== null && !isFresh;

    if (isFresh) {
      return {
        id: 'bambu-a1',
        name: 'Bambu Lab A1',
        connected: true,
        status: 'ok',
        adapterState: 'live',
        readOnly: true,
        mode: hasHttpMode ? 'http-bridge' : 'mqtt-readonly',
        telemetry: lastTelemetry,
        message: 'Salt okunur canlı telemetri bağlı (baskı kontrolü/müdahale kapalı).',
      };
    }

    if (isStale) {
      return {
        id: 'bambu-a1',
        name: 'Bambu Lab A1',
        connected: true,
        status: 'stale',
        adapterState: 'stale',
        readOnly: true,
        mode: hasHttpMode ? 'http-bridge' : 'mqtt-readonly',
        telemetry: lastTelemetry,
        message: lastError || 'Son baskı telemetrisi gösteriliyor; güncel veri bekleniyor.',
      };
    }

    return {
      id: 'bambu-a1',
      name: 'Bambu Lab A1',
      connected: false,
      status: 'error',
      adapterState: 'error',
      readOnly: true,
      mode: hasHttpMode ? 'http-bridge' : 'mqtt-readonly',
      telemetry: null,
      message: lastError || 'Bambu A1 bağlantısı bekleniyor…',
      missingStep: 'Yazıcı açık/aynı ağda mı ve erişim bilgileri/TLS ayarı doğru mu kontrol edin.',
    };
  }

  function close() {
    closed = true;
    resetMqttConnection();
  }

  return { getStatus, close };
}

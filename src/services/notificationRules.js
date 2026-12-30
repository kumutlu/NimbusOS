const ACTIVE_PRINT_STATES = new Set(['PRINTING', 'PREPARING', 'HEATING', 'PAUSED']);

function safeNum(v) {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function aqiBand(eaqi) {
  if (typeof eaqi !== 'number' || !Number.isFinite(eaqi)) return null;
  if (eaqi <= 20) return 1;
  if (eaqi <= 40) return 2;
  if (eaqi <= 60) return 3;
  if (eaqi <= 80) return 4;
  if (eaqi <= 100) return 5;
  return 6;
}

const AQI_BAND_NAMES = {
  en: { 1: 'Good', 2: 'Fair', 3: 'Moderate', 4: 'Poor', 5: 'Very Poor', 6: 'Extreme' },
  tr: { 1: 'İyi', 2: 'Uygun', 3: 'Orta', 4: 'Kötü', 5: 'Çok Kötü', 6: 'Aşırı Kötü' },
};

/* ── 1. Bambu Lab A1 Print Lifecycle Rules ── */
export function evaluateBambuTransition(prevState = {}, bambuStatus, rules = {}, nowMs = Date.now()) {
  const notifications = [];
  const next = {
    initialized: Boolean(prevState.initialized),
    lastCanonicalState: prevState.lastCanonicalState || 'UNKNOWN',
    lastJobId: prevState.lastJobId || null,
    wasPrinting: Boolean(prevState.wasPrinting),
    completedJobs: Array.isArray(prevState.completedJobs) ? [...prevState.completedJobs].slice(-25) : [],
    firedRemaining: prevState.firedRemaining && typeof prevState.firedRemaining === 'object' ? { ...prevState.firedRemaining } : {},
    lastErrorCode: prevState.lastErrorCode ?? null,
    lastFilamentRunout: Boolean(prevState.lastFilamentRunout),
    offlineSinceMs: prevState.offlineSinceMs ?? null,
    notifiedOffline: Boolean(prevState.notifiedOffline),
  };

  let completedEvent = false;

  if (!bambuStatus || bambuStatus.adapterState === 'ready_unconfigured') {
    return { nextState: next, notifications, completedEvent };
  }

  const enabled = rules.enabled !== false;
  const isConnected = Boolean(bambuStatus.connected && bambuStatus.adapterState === 'live');
  const tel = bambuStatus.telemetry || null;

  // Offline / online transition with grace period (avoids spam from short blips)
  if (!isConnected) {
    if (next.offlineSinceMs === null) {
      next.offlineSinceMs = nowMs;
    }
    const graceMs = Math.max(30, Number(rules.offlineGraceSec ?? 90)) * 1000;
    if (enabled && rules.notifyOffline !== false && next.initialized && !next.notifiedOffline && nowMs - next.offlineSinceMs >= graceMs) {
      next.notifiedOffline = true;
      notifications.push({
        dedupeKey: `bambu:offline:${Math.floor(next.offlineSinceMs / 60000)}`,
        source: 'bambu-a1',
        category: 'printer',
        severity: 'warning',
        titleEn: 'Bambu Lab A1 is offline',
        titleTr: 'Bambu Lab A1 çevrimdışı',
        bodyEn: 'Read-only telemetry has been unavailable. Active print status cannot be confirmed.',
        bodyTr: 'Salt okunur telemetri alınamıyor. Aktif baskı durumu doğrulanamıyor.',
        action: { type: 'open_app', app: 'home' },
      });
    }
    // CRITICAL: Never interpret a disconnect or missing telemetry as print completion!
    return { nextState: next, notifications, completedEvent: false };
  }

  // Printer is online & fresh
  if (next.notifiedOffline) {
    if (enabled && rules.notifyOnline !== false) {
      notifications.push({
        dedupeKey: `bambu:online:${Math.floor(nowMs / 60000)}`,
        source: 'bambu-a1',
        category: 'printer',
        severity: 'info',
        titleEn: 'Bambu Lab A1 is back online',
        titleTr: 'Bambu Lab A1 yeniden çevrimiçi',
        bodyEn: 'Live read-only telemetry connection restored.',
        bodyTr: 'Canlı salt okunur telemetri bağlantısı geri geldi.',
        action: { type: 'open_app', app: 'home' },
      });
    }
  }
  next.offlineSinceMs = null;
  next.notifiedOffline = false;

  if (!tel) return { nextState: next, notifications, completedEvent: false };

  const cState = String(tel.canonicalState || tel.state || 'UNKNOWN').toUpperCase();
  const jobId = tel.jobId || (tel.jobName ? `job:${tel.jobName}` : null);
  const jobLabel = tel.jobName || '3D Print';

  // On cold startup (never initialized before), snapshot current state WITHOUT firing historical finish/start alerts!
  if (!next.initialized) {
    next.initialized = true;
    next.lastCanonicalState = cState;
    next.lastJobId = jobId;
    next.wasPrinting = ACTIVE_PRINT_STATES.has(cState);
    if (cState === 'FINISHED' && jobId && !next.completedJobs.includes(jobId)) {
      next.completedJobs.push(jobId);
    }
    next.lastErrorCode = tel.printError ?? null;
    next.lastFilamentRunout = Boolean(tel.filamentRunout);
    return { nextState: next, notifications, completedEvent: false };
  }

  const prevCanonical = next.lastCanonicalState;
  const isNewJob = Boolean(jobId && jobId !== next.lastJobId);
  if (isNewJob) {
    next.firedRemaining = {};
    next.lastJobId = jobId;
  }

  // Print started transition
  if (cState === 'PRINTING' && (prevCanonical === 'IDLE' || prevCanonical === 'FINISHED' || prevCanonical === 'FAILED' || prevCanonical === 'UNKNOWN' || isNewJob)) {
    if (enabled && rules.notifyStarted !== false) {
      notifications.push({
        dedupeKey: `bambu:started:${jobId || Math.floor(nowMs / 60000)}`,
        source: 'bambu-a1',
        category: 'printer',
        severity: 'info',
        titleEn: 'Print started',
        titleTr: 'Baskı başladı',
        bodyEn: `${jobLabel}${tel.remainingMinutes !== null ? ` • ~${tel.remainingMinutes} min remaining` : ''}`,
        bodyTr: `${jobLabel}${tel.remainingMinutes !== null ? ` • ~${tel.remainingMinutes} dk kaldı` : ''}`,
        action: { type: 'open_activity', activity: 'bambu' },
        meta: { jobId, jobName: tel.jobName },
      });
    }
    next.wasPrinting = true;
  } else if (ACTIVE_PRINT_STATES.has(cState)) {
    next.wasPrinting = true;
  }

  // Print paused transition
  if (cState === 'PAUSED' && prevCanonical !== 'PAUSED') {
    if (enabled && rules.notifyPaused !== false) {
      notifications.push({
        dedupeKey: `bambu:paused:${jobId || 'current'}:${Math.floor(nowMs / 300000)}`,
        source: 'bambu-a1',
        category: 'printer',
        severity: 'warning',
        titleEn: 'Print paused',
        titleTr: 'Baskı duraklatıldı',
        bodyEn: `${jobLabel}${tel.progressPercent !== null ? ` (${tel.progressPercent}%)` : ''}`,
        bodyTr: `${jobLabel}${tel.progressPercent !== null ? ` (%${tel.progressPercent})` : ''}`,
        action: { type: 'open_activity', activity: 'bambu' },
      });
    }
  }

  // Remaining-time thresholds (only once per jobId!)
  if (enabled && cState === 'PRINTING' && typeof tel.remainingMinutes === 'number' && tel.remainingMinutes > 0) {
    const thKey = jobId || 'active';
    const firedSet = new Set(Array.isArray(next.firedRemaining[thKey]) ? next.firedRemaining[thKey] : []);
    const allThresholds = [...(Array.isArray(rules.remainingThresholds) ? rules.remainingThresholds : [])];
    if (typeof rules.customRemainingMin === 'number' && rules.customRemainingMin > 0) {
      allThresholds.push(rules.customRemainingMin);
    }
    for (const thr of [...new Set(allThresholds)].sort((a, b) => a - b)) {
      if (tel.remainingMinutes <= thr && !firedSet.has(thr)) {
        firedSet.add(thr);
        notifications.push({
          dedupeKey: `bambu:rem:${thKey}:${thr}`,
          source: 'bambu-a1',
          category: 'printer',
          severity: 'info',
          titleEn: `${tel.remainingMinutes} min remaining`,
          titleTr: `${tel.remainingMinutes} dk kaldı`,
          bodyEn: `${jobLabel} is nearing completion${tel.progressPercent !== null ? ` (${tel.progressPercent}%)` : ''}.`,
          bodyTr: `${jobLabel} tamamlanmak üzere${tel.progressPercent !== null ? ` (%${tel.progressPercent})` : ''}.`,
          action: { type: 'open_activity', activity: 'bambu' },
        });
      }
    }
    next.firedRemaining[thKey] = [...firedSet];
  }

  // Confirmed print completion (MUST be explicit FINISHED state after an active print, and NOT already notified for this jobId!)
  const completionKey = jobId || `finish:${prevCanonical}:${tel.totalLayers || ''}`;
  if (cState === 'FINISHED' && prevCanonical !== 'FINISHED' && next.wasPrinting && !next.completedJobs.includes(completionKey)) {
    next.completedJobs.push(completionKey);
    if (next.completedJobs.length > 25) next.completedJobs = next.completedJobs.slice(-25);
    next.wasPrinting = false;
    completedEvent = true;
    if (enabled && rules.notifyCompleted !== false) {
      notifications.push({
        dedupeKey: `bambu:completed:${completionKey}`,
        source: 'bambu-a1',
        category: 'printer',
        severity: 'success',
        titleEn: 'Print completed',
        titleTr: 'Baskı tamamlandı',
        bodyEn: `${jobLabel} finished successfully.`,
        bodyTr: `${jobLabel} başarıyla tamamlandı.`,
        action: { type: 'open_app', app: 'home' },
        meta: { jobId, jobName: tel.jobName },
      });
    }
  }

  // Failed print transition
  if (cState === 'FAILED' && prevCanonical !== 'FAILED') {
    next.wasPrinting = false;
    if (enabled && rules.notifyFailed !== false) {
      notifications.push({
        dedupeKey: `bambu:failed:${jobId || 'current'}:${Math.floor(nowMs / 60000)}`,
        source: 'bambu-a1',
        category: 'printer',
        severity: 'critical',
        titleEn: 'Print failed',
        titleTr: 'Baskı başarısız oldu',
        bodyEn: `${jobLabel} stopped with a failure state.`,
        bodyTr: `${jobLabel} hata durumu ile durdu.`,
        action: { type: 'open_app', app: 'home' },
      });
    }
  }

  // Explicit filament runout (ONLY when explicitly reported in telemetry)
  if (tel.filamentRunout === true && !next.lastFilamentRunout) {
    if (enabled && rules.notifyFilamentRunout !== false) {
      notifications.push({
        dedupeKey: `bambu:filament:${jobId || 'current'}:${Math.floor(nowMs / 300000)}`,
        source: 'bambu-a1',
        category: 'printer',
        severity: 'warning',
        titleEn: 'Filament runout reported',
        titleTr: 'Filament bitti uyarısı',
        bodyEn: 'Bambu Lab A1 explicitly reported a filament runout or feed issue.',
        bodyTr: 'Bambu Lab A1 filament bitmesi veya besleme sorunu bildirdi.',
        action: { type: 'open_app', app: 'home' },
      });
    }
  }
  next.lastFilamentRunout = Boolean(tel.filamentRunout);

  // Explicit non-zero printer error code
  const errCode = safeNum(tel.printError);
  if (errCode !== null && errCode > 0 && errCode !== next.lastErrorCode) {
    if (enabled && rules.notifyError !== false) {
      notifications.push({
        dedupeKey: `bambu:err:${errCode}:${Math.floor(nowMs / 300000)}`,
        source: 'bambu-a1',
        category: 'printer',
        severity: 'critical',
        titleEn: 'Printer error reported',
        titleTr: 'Yazıcı hatası bildirildi',
        bodyEn: `Bambu Lab A1 reported error code ${errCode}.`,
        bodyTr: `Bambu Lab A1 hata kodu ${errCode} bildirdi.`,
        action: { type: 'open_app', app: 'home' },
      });
    }
  }
  next.lastErrorCode = errCode;

  if (cState === 'IDLE') {
    next.wasPrinting = false;
  }
  next.lastCanonicalState = cState;

  return { nextState: next, notifications, completedEvent };
}

/* ── 2. Smart Life / Tuya Humidity & Temp Sensor Rules (Hysteresis + Sustained Duration) ── */
export function evaluateHumidityTransition(prevState = {}, humidityStatus, rules = {}, nowMs = Date.now()) {
  const notifications = [];
  const next = {
    initialized: Boolean(prevState.initialized),
    activeFlags: prevState.activeFlags && typeof prevState.activeFlags === 'object' ? { ...prevState.activeFlags } : {},
    pendingSince: prevState.pendingSince && typeof prevState.pendingSince === 'object' ? { ...prevState.pendingSince } : {},
    offlineSinceMs: prevState.offlineSinceMs ?? null,
    notifiedOffline: Boolean(prevState.notifiedOffline),
  };

  if (!humidityStatus || rules.enabled === false) {
    return { nextState: next, notifications };
  }

  const state = humidityStatus.adapterState;
  const sensor = humidityStatus.sensor || null;

  // Never trigger measurement alerts on pairing_required, waiting_for_report, unconfigured, or stale!
  if (state === 'pairing_required' || state === 'waiting_for_report' || state === 'ready_unconfigured' || state === 'empty') {
    return { nextState: next, notifications };
  }

  if (state !== 'live' || !sensor) {
    if (next.initialized && rules.notifyOffline !== false) {
      if (next.offlineSinceMs === null) next.offlineSinceMs = nowMs;
      if (!next.notifiedOffline && nowMs - next.offlineSinceMs >= 5 * 60_000) {
        next.notifiedOffline = true;
        notifications.push({
          dedupeKey: `humidity:offline:${Math.floor(next.offlineSinceMs / 300000)}`,
          source: 'bambulab-humidity',
          category: 'sensor',
          severity: 'warning',
          titleEn: 'Indoor Sensor offline',
          titleTr: 'Indoor Sensor çevrimdışı',
          bodyEn: 'No recent live readings are being received from the sensor.',
          bodyTr: 'Sensörden güncel canlı ölçüm alınamıyor.',
          action: { type: 'open_app', app: 'home' },
        });
      }
    }
    return { nextState: next, notifications };
  }

  // Fresh live reading arrived
  if (next.notifiedOffline && rules.notifyRecovery !== false) {
    notifications.push({
      dedupeKey: `humidity:restored:${Math.floor(nowMs / 60000)}`,
      source: 'bambulab-humidity',
      category: 'sensor',
      severity: 'info',
      titleEn: 'Sensor reporting restored',
      titleTr: 'Sensör verisi yeniden geldi',
      bodyEn: 'Indoor Sensor is sending live measurements again.',
      bodyTr: 'Indoor Sensor yeniden canlı ölçüm gönderiyor.',
      action: { type: 'open_app', app: 'home' },
    });
  }
  next.offlineSinceMs = null;
  next.notifiedOffline = false;

  // Reject stale observedAt (> 60 minutes old)
  const obsMs = Date.parse(sensor.observedAt || '');
  if (!Number.isFinite(obsMs) || nowMs - obsMs > 60 * 60_000) {
    return { nextState: next, notifications };
  }

  next.initialized = true;
  const minDurMs = Math.max(0, Number(rules.minDurationMin ?? 5)) * 60_000;
  const hHyst = Number(rules.hysteresisHumidity ?? 3);
  const tHyst = Number(rules.hysteresisTemp ?? 1);

  function checkThreshold(key, breached, recovered, cfg) {
    if (breached) {
      if (!next.activeFlags[key]) {
        if (!next.pendingSince[key]) next.pendingSince[key] = nowMs;
        if (nowMs - next.pendingSince[key] >= minDurMs) {
          next.activeFlags[key] = true;
          delete next.pendingSince[key];
          notifications.push({
            dedupeKey: `humidity:${key}:${Math.floor(nowMs / 1800_000)}`,
            source: 'bambulab-humidity',
            category: 'sensor',
            severity: cfg.severity,
            titleEn: cfg.titleEn,
            titleTr: cfg.titleTr,
            bodyEn: cfg.bodyEn,
            bodyTr: cfg.bodyTr,
            action: { type: 'open_app', app: 'home' },
          });
        }
      }
    } else {
      delete next.pendingSince[key];
      if (next.activeFlags[key] && recovered) {
        next.activeFlags[key] = false;
        if (rules.notifyRecovery !== false && cfg.recoveryEn) {
          notifications.push({
            dedupeKey: `humidity:${key}:rec:${Math.floor(nowMs / 1800_000)}`,
            source: 'bambulab-humidity',
            category: 'sensor',
            severity: 'info',
            titleEn: cfg.recoveryEn,
            titleTr: cfg.recoveryTr,
            bodyEn: cfg.recoveryBodyEn || '',
            bodyTr: cfg.recoveryBodyTr || '',
            action: { type: 'open_app', app: 'home' },
          });
        }
      }
    }
  }

  const hum = safeNum(sensor.humidityPercent);
  const temp = safeNum(sensor.temperatureC);
  const bat = safeNum(sensor.batteryPercent);

  if (hum !== null) {
    const warn = Number(rules.highHumidityWarn ?? 60);
    const crit = Number(rules.highHumidityCrit ?? 70);
    const low = Number(rules.lowHumidityWarn ?? 30);

    checkThreshold('humCrit', hum >= crit, hum <= crit - hHyst, {
      severity: 'critical',
      titleEn: `Critical humidity (${hum}%)`,
      titleTr: `Kritik nem seviyesi (%${hum})`,
      bodyEn: `Indoor Sensor stayed at or above ${crit}% for ${rules.minDurationMin ?? 5} min.`,
      bodyTr: `Indoor Sensor ${rules.minDurationMin ?? 5} dk boyunca %${crit} ve üzerinde kaldı.`,
      recoveryEn: 'Humidity returned below critical level',
      recoveryTr: 'Nem kritik seviyenin altına indi',
      recoveryBodyEn: `Current humidity: ${hum}%.`,
      recoveryBodyTr: `Güncel nem: %${hum}.`,
    });
    if (hum < crit) {
      checkThreshold('humHigh', hum >= warn, hum <= warn - hHyst, {
        severity: 'warning',
        titleEn: `High humidity (${hum}%)`,
        titleTr: `Yüksek nem (%${hum})`,
        bodyEn: `Indoor Sensor stayed at or above ${warn}% for ${rules.minDurationMin ?? 5} min.`,
        bodyTr: `Indoor Sensor ${rules.minDurationMin ?? 5} dk boyunca %${warn} ve üzerinde kaldı.`,
        recoveryEn: 'Humidity returned to normal',
        recoveryTr: 'Nem normal seviyeye döndü',
        recoveryBodyEn: `Current humidity: ${hum}%.`,
        recoveryBodyTr: `Güncel nem: %${hum}.`,
      });
    }
    checkThreshold('humLow', hum <= low, hum >= low + hHyst, {
      severity: 'warning',
      titleEn: `Low humidity (${hum}%)`,
      titleTr: `Düşük nem (%${hum})`,
      bodyEn: `Indoor Sensor stayed at or below ${low}% for ${rules.minDurationMin ?? 5} min.`,
      bodyTr: `Indoor Sensor ${rules.minDurationMin ?? 5} dk boyunca %${low} ve altında kaldı.`,
      recoveryEn: 'Humidity recovered above low threshold',
      recoveryTr: 'Nem alt eşiğin üzerine çıktı',
    });
  }

  if (temp !== null) {
    const highT = Number(rules.highTempWarn ?? 28);
    const lowT = Number(rules.lowTempWarn ?? 12);
    checkThreshold('tempHigh', temp >= highT, temp <= highT - tHyst, {
      severity: 'warning',
      titleEn: `High temperature (${temp}°C)`,
      titleTr: `Yüksek sıcaklık (${temp}°C)`,
      bodyEn: `Indoor Sensor reported ${temp}°C (threshold ${highT}°C).`,
      bodyTr: `Indoor Sensor ${temp}°C ölçtü (eşik ${highT}°C).`,
      recoveryEn: 'Temperature returned to normal',
      recoveryTr: 'Sıcaklık normale döndü',
    });
    checkThreshold('tempLow', temp <= lowT, temp >= lowT + tHyst, {
      severity: 'warning',
      titleEn: `Low temperature (${temp}°C)`,
      titleTr: `Düşük sıcaklık (${temp}°C)`,
      bodyEn: `Indoor Sensor reported ${temp}°C (threshold ${lowT}°C).`,
      bodyTr: `Indoor Sensor ${temp}°C ölçtü (eşik ${lowT}°C).`,
      recoveryEn: 'Temperature rose above low threshold',
      recoveryTr: 'Sıcaklık alt eşiğin üzerine çıktı',
    });
  }

  if (bat !== null) {
    const batLow = Number(rules.batteryLowPercent ?? 20);
    checkThreshold('batLow', bat <= batLow, bat >= batLow + 10, {
      severity: 'warning',
      titleEn: `Sensor battery low (${bat}%)`,
      titleTr: `Sensör pili düşük (%${bat})`,
      bodyEn: 'Consider replacing or recharging Indoor Sensor battery.',
      bodyTr: 'Indoor Sensor pilini yenilemeniz önerilir.',
    });
  }

  return { nextState: next, notifications };
}

/* ── 3. Weather & AQI Rules (accurate hourly resolution wording) ── */
export function evaluateWeatherTransition(prevState = {}, weatherPayload, rules = {}, nowMs = Date.now()) {
  const notifications = [];
  const next = {
    lastAqiBand: prevState.lastAqiBand ?? null,
    cooldowns: prevState.cooldowns && typeof prevState.cooldowns === 'object' ? { ...prevState.cooldowns } : {},
  };

  if (!weatherPayload || weatherPayload.status === 'offline' || rules.enabled === false) {
    return { nextState: next, notifications };
  }

  const w = weatherPayload.data?.weather || null;
  const aqi = weatherPayload.data?.airQuality || null;
  const loc = weatherPayload.location || 'Nottingham';
  const cooldownMs = Math.max(15, Number(rules.cooldownMin ?? 180)) * 60_000;

  function canFire(key) {
    const until = next.cooldowns[key] || 0;
    if (nowMs < until) return false;
    next.cooldowns[key] = nowMs + cooldownMs;
    return true;
  }

  if (w) {
    const hourly = Array.isArray(w.hourlyForecast) ? w.hourlyForecast.slice(0, 6) : [];
    const rainThr = Number(rules.rainProbThreshold ?? 70);
    const rainHr = hourly.find((h) => safeNum(h.precipitationProbabilityPercent) >= rainThr);
    if (rainHr && canFire(`rain:${loc}`)) {
      const hrStr = typeof rainHr.time === 'string' ? rainHr.time.slice(11, 16) : '';
      notifications.push({
        dedupeKey: `weather:rain:${loc}:${Math.floor(nowMs / cooldownMs)}`,
        source: 'open-meteo',
        category: 'weather',
        severity: 'info',
        titleEn: `Rain forecast for ${loc}`,
        titleTr: `${loc} için yağış beklentisi`,
        bodyEn: `Hourly forecast shows ${Math.round(rainHr.precipitationProbabilityPercent)}% rain chance around ${hrStr} (Open-Meteo).`,
        bodyTr: `Saatlik tahminde ${hrStr} civarı %${Math.round(rainHr.precipitationProbabilityPercent)} yağış olasılığı (Open-Meteo).`,
        action: { type: 'open_sheet', sheet: 'weather' },
      });
    }

    if (rules.snowExpected !== false) {
      const snowHr = hourly.find((h) => [71, 73, 75, 77, 85, 86].includes(h.weatherCode));
      if (snowHr && canFire(`snow:${loc}`)) {
        const hrStr = typeof snowHr.time === 'string' ? snowHr.time.slice(11, 16) : '';
        notifications.push({
          dedupeKey: `weather:snow:${loc}:${Math.floor(nowMs / cooldownMs)}`,
          source: 'open-meteo',
          category: 'weather',
          severity: 'warning',
          titleEn: `Snow in hourly forecast`,
          titleTr: `Saatlik tahminde kar`,
          bodyEn: `Open-Meteo hourly forecast indicates snow around ${hrStr} in ${loc}.`,
          bodyTr: `Open-Meteo saatlik tahmini ${loc} için ${hrStr} civarı kar gösteriyor.`,
          action: { type: 'open_sheet', sheet: 'weather' },
        });
      }
    }

    const windThr = Number(rules.windKmhThreshold ?? 50);
    if (safeNum(w.windSpeedKmh) !== null && w.windSpeedKmh >= windThr && canFire(`wind:${loc}`)) {
      notifications.push({
        dedupeKey: `weather:wind:${loc}:${Math.floor(nowMs / cooldownMs)}`,
        source: 'open-meteo',
        category: 'weather',
        severity: 'warning',
        titleEn: `Strong winds (${Math.round(w.windSpeedKmh)} km/h)`,
        titleTr: `Kuvvetli rüzgâr (${Math.round(w.windSpeedKmh)} km/s)`,
        bodyEn: `Current observed wind speed in ${loc} exceeds your ${windThr} km/h threshold.`,
        bodyTr: `${loc} güncel rüzgâr hızı ${windThr} km/s eşiğini aştı.`,
        action: { type: 'open_sheet', sheet: 'weather' },
      });
    }

    const temp = safeNum(w.temperatureC);
    if (temp !== null) {
      const lowThr = Number(rules.lowTempC ?? 2);
      const highThr = Number(rules.highTempC ?? 28);
      if (rules.frostRisk !== false && temp <= 0) {
        if (canFire(`frost:${loc}`)) {
          notifications.push({
            dedupeKey: `weather:frost:${loc}:${Math.floor(nowMs / cooldownMs)}`,
            source: 'open-meteo',
            category: 'weather',
            severity: 'warning',
            titleEn: `Frost risk (${Math.round(temp)}°C)`,
            titleTr: `Don riski (${Math.round(temp)}°C)`,
            bodyEn: `Temperature in ${loc} is at or below freezing (Open-Meteo).`,
            bodyTr: `${loc} sıcaklığı donma noktası veya altında (Open-Meteo).`,
            action: { type: 'open_sheet', sheet: 'weather' },
          });
        }
      } else if (temp <= lowThr && canFire(`lowTemp:${loc}`)) {
        notifications.push({
          dedupeKey: `weather:lowtemp:${loc}:${Math.floor(nowMs / cooldownMs)}`,
          source: 'open-meteo',
          category: 'weather',
          severity: 'info',
          titleEn: `Cold weather (${Math.round(temp)}°C)`,
          titleTr: `Düşük sıcaklık (${Math.round(temp)}°C)`,
          bodyEn: `${loc} dropped to or below your ${lowThr}°C threshold.`,
          bodyTr: `${loc} sıcaklığı ${lowThr}°C eşiğine veya altına indi.`,
          action: { type: 'open_sheet', sheet: 'weather' },
        });
      } else if (temp >= highThr && canFire(`highTemp:${loc}`)) {
        notifications.push({
          dedupeKey: `weather:hightemp:${loc}:${Math.floor(nowMs / cooldownMs)}`,
          source: 'open-meteo',
          category: 'weather',
          severity: 'warning',
          titleEn: `High temperature (${Math.round(temp)}°C)`,
          titleTr: `Yüksek sıcaklık (${Math.round(temp)}°C)`,
          bodyEn: `${loc} reached your ${highThr}°C threshold.`,
          bodyTr: `${loc} sıcaklığı ${highThr}°C eşiğine ulaştı.`,
          action: { type: 'open_sheet', sheet: 'weather' },
        });
      }
    }
  }

  if (aqi && rules.aqiChange !== false) {
    const band = aqiBand(aqi.europeanAqi);
    if (band !== null && next.lastAqiBand !== null && band !== next.lastAqiBand) {
      if (band >= 3 && band > next.lastAqiBand && canFire(`aqi:down:${loc}`)) {
        notifications.push({
          dedupeKey: `weather:aqi:worse:${loc}:${band}:${Math.floor(nowMs / cooldownMs)}`,
          source: 'open-meteo',
          category: 'weather',
          severity: band >= 4 ? 'warning' : 'info',
          titleEn: `Air quality is now ${AQI_BAND_NAMES.en[band]}`,
          titleTr: `Hava kalitesi ${AQI_BAND_NAMES.tr[band]} seviyesine indi`,
          bodyEn: `European AQI moved to ${Math.round(aqi.europeanAqi)} in ${loc}.`,
          bodyTr: `${loc} Avrupa AQI değeri ${Math.round(aqi.europeanAqi)} oldu.`,
          action: { type: 'open_sheet', sheet: 'aqi' },
        });
      } else if (next.lastAqiBand >= 3 && band <= 2 && canFire(`aqi:up:${loc}`)) {
        notifications.push({
          dedupeKey: `weather:aqi:better:${loc}:${band}:${Math.floor(nowMs / cooldownMs)}`,
          source: 'open-meteo',
          category: 'weather',
          severity: 'success',
          titleEn: `Air quality improved (${AQI_BAND_NAMES.en[band]})`,
          titleTr: `Hava kalitesi iyileşti (${AQI_BAND_NAMES.tr[band]})`,
          bodyEn: `European AQI is now ${Math.round(aqi.europeanAqi)} in ${loc}.`,
          bodyTr: `${loc} Avrupa AQI değeri ${Math.round(aqi.europeanAqi)} oldu.`,
          action: { type: 'open_sheet', sheet: 'aqi' },
        });
      }
    }
    if (band !== null) next.lastAqiBand = band;
  }

  return { nextState: next, notifications };
}

/* ── 4. Breaking News Rules ── */
export function evaluateBreakingTransition(prevState = {}, items = [], rules = {}, nowMs = Date.now()) {
  const notifications = [];
  const seen = new Set(Array.isArray(prevState.seenIds) ? prevState.seenIds : []);
  const next = { seenIds: [...seen].slice(-100) };

  if (rules.enabled === false || rules.frequency === 'off') {
    return { nextState: next, notifications };
  }
  if (!Array.isArray(items) || items.length === 0) {
    return { nextState: next, notifications };
  }

  for (const item of items) {
    if (!item?.id || !item.title || seen.has(item.id)) continue;
    seen.add(item.id);
    notifications.push({
      dedupeKey: `breaking:${item.id}`,
      source: item.source || 'bbc',
      category: 'news',
      severity: 'critical',
      titleEn: `Breaking: ${item.sourceLabel || 'BBC News'}`,
      titleTr: `Son Dakika: ${item.sourceLabel || 'BBC News'}`,
      bodyEn: item.title,
      bodyTr: item.title,
      action: item.link ? { type: 'open_url', url: item.link } : { type: 'open_tab', tab: 'world' },
      meta: { itemId: item.id, publishedAt: item.publishedAt || new Date(nowMs).toISOString() },
    });
  }

  next.seenIds = [...seen].slice(-100);
  return { nextState: next, notifications };
}

/* ── 5. Home Server Rules (sustained checks + distinct failure modes) ── */
export function evaluateHomeServerTransition(prevState = {}, systemPayload, rules = {}, nowMs = Date.now()) {
  const notifications = [];
  const next = {
    streaks: prevState.streaks && typeof prevState.streaks === 'object' ? { ...prevState.streaks } : {},
    active: prevState.active && typeof prevState.active === 'object' ? { ...prevState.active } : {},
    cooldowns: prevState.cooldowns && typeof prevState.cooldowns === 'object' ? { ...prevState.cooldowns } : {},
  };

  if (!systemPayload || rules.enabled === false) {
    return { nextState: next, notifications };
  }

  const required = Math.max(1, Number(rules.sustainedChecks ?? 2));
  const cooldownMs = Math.max(5, Number(rules.cooldownMin ?? 30)) * 60_000;

  function evalCondition(key, breached, cfg) {
    if (breached) {
      next.streaks[key] = (next.streaks[key] || 0) + 1;
      if (next.streaks[key] >= required && !next.active[key] && nowMs >= (next.cooldowns[key] || 0)) {
        next.active[key] = true;
        next.cooldowns[key] = nowMs + cooldownMs;
        notifications.push({
          dedupeKey: `srv:${key}:${Math.floor(nowMs / cooldownMs)}`,
          source: 'home-server',
          category: 'system',
          severity: cfg.severity,
          titleEn: cfg.titleEn,
          titleTr: cfg.titleTr,
          bodyEn: cfg.bodyEn,
          bodyTr: cfg.bodyTr,
          action: { type: 'open_app', app: 'system' },
        });
      }
    } else {
      next.streaks[key] = 0;
      if (next.active[key]) {
        next.active[key] = false;
        if (rules.notifyRecovery !== false && cfg.recEn) {
          notifications.push({
            dedupeKey: `srv:${key}:rec:${Math.floor(nowMs / 60000)}`,
            source: 'home-server',
            category: 'system',
            severity: 'success',
            titleEn: cfg.recEn,
            titleTr: cfg.recTr,
            bodyEn: cfg.recBodyEn || '',
            bodyTr: cfg.recBodyTr || '',
            action: { type: 'open_app', app: 'system' },
          });
        }
      }
    }
  }

  const srv = systemPayload.server || {};
  const maxTemp = Array.isArray(srv.temperatures) && srv.temperatures.length > 0
    ? Math.max(...srv.temperatures.map((t) => safeNum(t.celsius) ?? -999))
    : null;
  if (maxTemp !== null && maxTemp > -900) {
    const tempThr = Number(rules.cpuTempC ?? 80);
    evalCondition('cpuTemp', maxTemp >= tempThr, {
      severity: 'warning',
      titleEn: `High server temperature (${Math.round(maxTemp)}°C)`,
      titleTr: `Yüksek sunucu sıcaklığı (${Math.round(maxTemp)}°C)`,
      bodyEn: `CPU/thermal zone stayed at or above ${tempThr}°C.`,
      bodyTr: `CPU/sıcaklık bölgesi ${tempThr}°C ve üzerinde kaldı.`,
      recEn: 'Server temperature normalized',
      recTr: 'Sunucu sıcaklığı normale döndü',
    });
  }

  const rootDisk = Array.isArray(srv.disks) ? srv.disks.find((dk) => dk.path === '/') || srv.disks[0] : null;
  if (rootDisk) {
    const pct = safeNum(rootDisk.percent);
    const freeGb = safeNum(rootDisk.available) !== null ? rootDisk.available / (1024 ** 3) : null;
    if (pct !== null) {
      evalCondition('diskHigh', pct >= Number(rules.diskPercent ?? 85), {
        severity: 'warning',
        titleEn: `High disk usage (${Math.round(pct)}%)`,
        titleTr: `Yüksek disk kullanımı (%${Math.round(pct)})`,
        bodyEn: 'Root storage exceeded your configured threshold.',
        bodyTr: 'Ana disk doluluk oranı belirlenen eşiği aştı.',
        recEn: 'Disk usage back below threshold',
        recTr: 'Disk kullanımı eşiğin altına indi',
      });
    }
    if (freeGb !== null) {
      evalCondition('diskLow', freeGb <= Number(rules.freeDiskGb ?? 10), {
        severity: 'critical',
        titleEn: `Low storage (${freeGb.toFixed(1)} GB free)`,
        titleTr: `Düşük boş alan (${freeGb.toFixed(1)} GB)`,
        bodyEn: 'Available disk space on home server is running low.',
        bodyTr: 'Ev sunucusunda boş disk alanı azalıyor.',
        recEn: 'Available storage recovered',
        recTr: 'Disk boş alanı normale döndü',
      });
    }
  }

  // Distinct monitoring hub check
  evalCondition('hubDown', systemPayload.homeHubConnected === false, {
    severity: 'warning',
    titleEn: 'Monitoring service unavailable',
    titleTr: 'İzleme servisi erişilemiyor',
    bodyEn: 'Home Server Hub did not respond. Individual service status may be incomplete.',
    bodyTr: 'Home Server Hub yanıt vermedi. Servis durumları eksik olabilir.',
    recEn: 'Monitoring service restored',
    recTr: 'İzleme servisi geri geldi',
  });

  if (rules.notifyPiholeDown !== false && systemPayload.pihole?.installed) {
    evalCondition('piholeDown', systemPayload.pihole.running === false, {
      severity: 'critical',
      titleEn: 'Pi-hole DNS unavailable',
      titleTr: 'Pi-hole DNS durdu',
      bodyEn: 'Local DNS filtering service is not running on port 53.',
      bodyTr: 'Yerel DNS filtreleme servisi port 53 üzerinde çalışmıyor.',
      recEn: 'Pi-hole DNS restored',
      recTr: 'Pi-hole DNS yeniden çalışıyor',
    });
  }

  if (rules.notifyInternetDown !== false && systemPayload.internet) {
    evalCondition('internetDown', systemPayload.internet.online === false, {
      severity: 'critical',
      titleEn: 'Internet connection issue',
      titleTr: 'İnternet bağlantı sorunu',
      bodyEn: 'Outbound connectivity probe failed from the home server.',
      bodyTr: 'Ev sunucusundan dış internet bağlantısı doğrulanamadı.',
      recEn: 'Internet connection restored',
      recTr: 'İnternet bağlantısı geri geldi',
    });
  }

  if (rules.notifyServiceDown !== false && Array.isArray(systemPayload.services)) {
    const downServices = systemPayload.services.filter((s) => s && s.state === 'down').map((s) => s.id);
    for (const id of downServices) {
      evalCondition(`svc:${id}`, true, {
        severity: 'warning',
        titleEn: `Service unavailable: ${id}`,
        titleTr: `Servis erişilemiyor: ${id}`,
        bodyEn: 'Home Server Hub reported this service as down.',
        bodyTr: 'Home Server Hub bu servisin kapalı olduğunu bildirdi.',
        recEn: `Service restored: ${id}`,
        recTr: `Servis geri geldi: ${id}`,
      });
    }
    for (const key of Object.keys(next.active)) {
      if (key.startsWith('svc:') && next.active[key]) {
        const id = key.slice(4);
        if (!downServices.includes(id)) {
          evalCondition(key, false, {
            recEn: `Service restored: ${id}`,
            recTr: `Servis geri geldi: ${id}`,
          });
        }
      }
    }
  }

  return { nextState: next, notifications };
}

/* ── 6. Privacy-Safe Family / Queki Rules (NEVER exposes child names/tasks/balances!) ── */
export function evaluateFamilyTransition(prevState = {}, familyPayload, rules = {}, nowMs = Date.now()) {
  const notifications = [];
  const next = {
    lastTaskCount: prevState.lastTaskCount ?? null,
    lastCompletedCount: prevState.lastCompletedCount ?? null,
    lastEventCount: prevState.lastEventCount ?? null,
  };
  if (!familyPayload || rules.enabled === false) return { nextState: next, notifications };

  const items = Array.isArray(familyPayload.items) ? familyPayload.items : [];
  const queki = items.find((i) => i.id === 'queki' && i.adapterState === 'live');
  if (queki && Array.isArray(queki.tasks)) {
    const total = queki.tasks.length;
    const completed = queki.tasks.filter((t) => t.completed).length;
    if (next.lastTaskCount !== null && (total !== next.lastTaskCount || completed !== next.lastCompletedCount)) {
      notifications.push({
        dedupeKey: `family:tasks:${total}:${completed}:${Math.floor(nowMs / 300000)}`,
        source: 'queki',
        category: 'family',
        severity: 'info',
        titleEn: 'Family tasks updated',
        titleTr: 'Aile görevleri güncellendi',
        bodyEn: 'Open My Tasks on the shared tablet for authorised details.',
        bodyTr: 'Yetkili ayrıntılar için ortak tablette Görevlerim ekranını açın.',
        action: { type: 'open_app', app: 'family' },
      });
    }
    next.lastTaskCount = total;
    next.lastCompletedCount = completed;
  }

  const cal = items.find((i) => i.id === 'family-calendar' && i.adapterState === 'live');
  if (cal && Array.isArray(cal.events)) {
    const evCount = cal.events.length;
    if (next.lastEventCount !== null && evCount > next.lastEventCount) {
      notifications.push({
        dedupeKey: `family:cal:${evCount}:${Math.floor(nowMs / 600000)}`,
        source: 'family-calendar',
        category: 'family',
        severity: 'info',
        titleEn: 'Upcoming family event',
        titleTr: 'Yaklaşan aile etkinliği',
        bodyEn: 'A new event was added to the family calendar.',
        bodyTr: 'Aile takvimine yeni bir etkinlik eklendi.',
        action: { type: 'open_app', app: 'family' },
      });
    }
    next.lastEventCount = evCount;
  }

  return { nextState: next, notifications };
}

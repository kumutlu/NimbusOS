export const BRIEFING_DISMISS_KEY = 'nottingham_briefing_dismissed_v4';

function localHmAndDate(date, timezone = 'Europe/London') {
  try {
    const fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const parts = fmt.formatToParts(date);
    const y = parts.find((p) => p.type === 'year')?.value;
    const m = parts.find((p) => p.type === 'month')?.value;
    const d = parts.find((p) => p.type === 'day')?.value;
    let hh = Number(parts.find((p) => p.type === 'hour')?.value || '0');
    const mm = Number(parts.find((p) => p.type === 'minute')?.value || '0');
    if (hh === 24) hh = 0;
    return { dateKey: `${y}-${m}-${d}`, minutes: hh * 60 + mm, hour: hh };
  } catch {
    return { dateKey: date.toISOString().slice(0, 10), minutes: date.getUTCHours() * 60 + date.getUTCMinutes(), hour: date.getUTCHours() };
  }
}

function parseHm(hm, fallbackMin) {
  const m = typeof hm === 'string' && hm.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return fallbackMin;
  return Number(m[1]) * 60 + Number(m[2]);
}

export function getDismissedBriefingKeys(storage = globalThis.localStorage) {
  try {
    const parsed = JSON.parse(storage?.getItem?.(BRIEFING_DISMISS_KEY) || '[]');
    return Array.isArray(parsed) ? parsed.slice(-14) : [];
  } catch {
    return [];
  }
}

export function dismissBriefingKey(key, storage = globalThis.localStorage) {
  const list = getDismissedBriefingKeys(storage);
  if (!list.includes(key)) list.push(key);
  try {
    storage?.setItem?.(BRIEFING_DISMISS_KEY, JSON.stringify(list.slice(-14)));
  } catch {}
}

export function detectDueBriefing(date, prefs = {}, timezone = 'Europe/London', storage = globalThis.localStorage) {
  const hs = prefs.homeScreen || {};
  const { dateKey, minutes } = localHmAndDate(date, timezone);
  const dismissed = getDismissedBriefingKeys(storage);

  if (hs.briefingMorningEnabled !== false) {
    const mStart = parseHm(hs.briefingMorningTime, 7 * 60);
    const key = `${dateKey}:morning`;
    if (minutes >= mStart && minutes < mStart + 90 && !dismissed.includes(key)) {
      return { period: 'morning', key };
    }
  }
  if (hs.briefingEveningEnabled !== false) {
    const eStart = parseHm(hs.briefingEveningTime, 19 * 60);
    const key = `${dateKey}:evening`;
    if (minutes >= eStart && minutes < eStart + 90 && !dismissed.includes(key)) {
      return { period: 'evening', key };
    }
  }
  return null;
}

export function buildBriefing({ period = 'morning', lang = 'en', locationName = 'Nottingham', weatherPayload, worldItems, marketsItems, homePayload } = {}) {
  const isTr = lang === 'tr';
  const w = weatherPayload?.data?.weather || null;
  const aqi = weatherPayload?.data?.airQuality || null;
  const lines = [];

  if (period === 'morning') {
    const greeting = isTr ? `Günaydın — ${locationName}` : `Good morning — ${locationName}`;
    if (w) {
      const temp = w.temperatureC !== null ? `${Math.round(w.temperatureC)}°C` : null;
      const hiLo = w.tempMaxC !== null && w.tempMinC !== null ? `${Math.round(w.tempMinC)}° / ${Math.round(w.tempMaxC)}°` : null;
      if (temp) {
        lines.push({
          icon: 'weather',
          text: isTr
            ? `Şu an ${temp}${hiLo ? ` (bugün ${hiLo})` : ''}${w.precipitationProbabilityPercent !== null ? `, yağış olasılığı %${Math.round(w.precipitationProbabilityPercent)}` : ''}.`
            : `Currently ${temp}${hiLo ? ` (today ${hiLo})` : ''}${w.precipitationProbabilityPercent !== null ? `, ${Math.round(w.precipitationProbabilityPercent)}% rain chance` : ''}.`,
        });
      }
    }
    if (aqi?.europeanAqi !== null && aqi?.europeanAqi !== undefined) {
      lines.push({
        icon: 'aqi',
        text: isTr
          ? `Avrupa Hava Kalitesi İndeksi: ${Math.round(aqi.europeanAqi)} (${aqi.europeanAqiLabel || '—'}).`
          : `European Air Quality Index: ${Math.round(aqi.europeanAqi)}.`,
      });
    }
    if (Array.isArray(worldItems) && worldItems.length > 0) {
      lines.push({
        icon: 'news',
        text: isTr ? `Öne çıkan: ${worldItems[0].title}` : `Top story: ${worldItems[0].title}`,
      });
    }
    if (Array.isArray(marketsItems) && marketsItems.length > 0) {
      const first = marketsItems[0];
      if (typeof first.changePercent === 'number') {
        const sign = first.changePercent >= 0 ? '+' : '';
        lines.push({
          icon: 'markets',
          text: `${first.label}: ${sign}${first.changePercent.toFixed(2)}%`,
        });
      }
    }
    const humDev = (homePayload?.devices || []).find((d) => d.id === 'bambulab-humidity' && d.adapterState === 'live' && d.sensor);
    if (humDev) {
      lines.push({
        icon: 'home',
        text: isTr
          ? `Indoor Sensor: ${humDev.sensor.temperatureC}°C • %${humDev.sensor.humidityPercent} nem.`
          : `Indoor Sensor: ${humDev.sensor.temperatureC}°C • ${humDev.sensor.humidityPercent}% humidity.`,
      });
    }
    return { period, title: greeting, subtitle: isTr ? 'Sabah Özeti' : 'Morning Briefing', lines };
  }

  // Evening briefing
  const greeting = isTr ? `İyi akşamlar — ${locationName}` : `Good evening — ${locationName}`;
  if (w?.tomorrow) {
    const tm = w.tomorrow;
    const hiLo = tm.tempMinC !== null && tm.tempMaxC !== null ? `${Math.round(tm.tempMinC)}° / ${Math.round(tm.tempMaxC)}°` : null;
    lines.push({
      icon: 'weather',
      text: isTr
        ? `Yarın: ${hiLo || '—'}${tm.precipProbMax !== null ? `, en yüksek yağış olasılığı %${Math.round(tm.precipProbMax)}` : ''}.`
        : `Tomorrow: ${hiLo || '—'}${tm.precipProbMax !== null ? `, max rain chance ${Math.round(tm.precipProbMax)}%` : ''}.`,
    });
  }
  const bambu = (homePayload?.devices || []).find((d) => d.id === 'bambu-a1' && d.adapterState === 'live' && d.telemetry);
  if (bambu) {
    lines.push({
      icon: 'printer',
      text: isTr
        ? `Bambu Lab A1: ${bambu.telemetry.canonicalState || bambu.telemetry.state} (Nozzle ${bambu.telemetry.nozzleTemp ?? '—'}°C).`
        : `Bambu Lab A1: ${bambu.telemetry.canonicalState || bambu.telemetry.state} (Nozzle ${bambu.telemetry.nozzleTemp ?? '—'}°C).`,
    });
  }
  const humDev = (homePayload?.devices || []).find((d) => d.id === 'bambulab-humidity' && d.adapterState === 'live' && d.sensor);
  if (humDev) {
    lines.push({
      icon: 'home',
      text: isTr
        ? `Ev ortamı: ${humDev.sensor.temperatureC}°C • %${humDev.sensor.humidityPercent} nem.`
        : `Home environment: ${humDev.sensor.temperatureC}°C • ${humDev.sensor.humidityPercent}% humidity.`,
    });
  }
  return { period, title: greeting, subtitle: isTr ? 'Akşam Özeti' : 'Evening Briefing', lines };
}

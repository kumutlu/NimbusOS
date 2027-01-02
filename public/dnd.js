function parseHmMinutes(hm, fallbackMin) {
  if (typeof hm !== 'string') return fallbackMin;
  const m = hm.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return fallbackMin;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return fallbackMin;
  return hh * 60 + mm;
}

function getLocalDayAndMinutes(date, timezone = 'Europe/London') {
  try {
    const fmt = new Intl.DateTimeFormat('en-GB', {
      timeZone: timezone,
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const parts = fmt.formatToParts(date);
    const weekday = parts.find((p) => p.type === 'weekday')?.value || 'Mon';
    let hh = Number(parts.find((p) => p.type === 'hour')?.value || '0');
    const mm = Number(parts.find((p) => p.type === 'minute')?.value || '0');
    if (hh === 24) hh = 0;
    const isWeekend = weekday === 'Sat' || weekday === 'Sun';
    return { isWeekend, minutes: hh * 60 + mm };
  } catch {
    const d = date.getUTCDay();
    return {
      isWeekend: d === 0 || d === 6,
      minutes: date.getUTCHours() * 60 + date.getUTCMinutes(),
    };
  }
}

export function isInQuietHours(date, dnd = {}, timezone = 'Europe/London') {
  if (!dnd || dnd.enabled === false) return false;
  const { isWeekend, minutes } = getLocalDayAndMinutes(date, timezone);
  const startMin = parseHmMinutes(isWeekend ? dnd.weekendStart : dnd.weekdayStart, isWeekend ? 23 * 60 : 22 * 60);
  const endMin = parseHmMinutes(isWeekend ? dnd.weekendEnd : dnd.weekdayEnd, isWeekend ? 8 * 60 : 7 * 60);

  if (startMin === endMin) return false;
  if (startMin > endMin) {
    return minutes >= startMin || minutes < endMin;
  }
  return minutes >= startMin && minutes < endMin;
}

export function isDndActive(date, dnd = {}, timezone = 'Europe/London') {
  return Boolean(dnd?.manualActive) || isInQuietHours(date, dnd, timezone);
}

export function shouldShowBanner(notification, dnd = {}, now = new Date(), timezone = 'Europe/London', bannersEnabled = true) {
  if (!bannersEnabled) return false;
  if (dnd?.manualActive === true) return false;
  if (!isInQuietHours(now, dnd, timezone)) return true;
  if (dnd.suppressBanners === false) return true;
  if (dnd.allowCritical !== false && notification?.severity === 'critical') return true;
  const allowed = Array.isArray(dnd.allowedCategories) ? dnd.allowedCategories : [];
  if (notification?.category && allowed.includes(notification.category)) return true;
  return false;
}

export function shouldPlaySound(notification, dnd = {}, now = new Date(), timezone = 'Europe/London', soundsEnabled = false) {
  if (!soundsEnabled) return false;
  if (dnd?.manualActive === true) return false;
  if (!isInQuietHours(now, dnd, timezone)) return true;
  if (dnd.suppressSounds !== false) return false;
  if (dnd.allowCritical !== false && notification?.severity === 'critical') return true;
  return false;
}

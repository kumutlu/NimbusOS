export const SLEEP_START_HOUR = 22;
export const SLEEP_END_HOUR = 7;
export const SLEEP_PEEK_MS = 30 * 1000;
export const DEFAULT_WAKE_DURATION_MIN = 5;
export const WAKE_DURATION_OPTIONS_MIN = Object.freeze([2, 5, 10, 15]);

export function normalizeWakeDurationMin(val) {
  const num = Number(val);
  if (WAKE_DURATION_OPTIONS_MIN.includes(num)) return num;
  return DEFAULT_WAKE_DURATION_MIN;
}

export function getWakeDurationMs(minutes) {
  return normalizeWakeDurationMin(minutes) * 60 * 1000;
}

export function getLocalHour(date, timezone = 'Europe/London') {
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone,
    hour: '2-digit',
    hour12: false,
  });
  const parsed = Number(formatter.format(date));
  if (!Number.isFinite(parsed)) return date.getUTCHours();
  return parsed === 24 ? 0 : parsed;
}

export function isInSleepWindow(
  date,
  timezone = 'Europe/London',
  startHour = SLEEP_START_HOUR,
  endHour = SLEEP_END_HOUR,
) {
  const hour = getLocalHour(date, timezone);
  if (startHour === endHour) return false;
  if (startHour > endHour) {
    return hour >= startHour || hour < endHour;
  }
  return hour >= startHour && hour < endHour;
}

export function computeStayAwakeUntilMs(
  now,
  timezone = 'Europe/London',
  startHour = SLEEP_START_HOUR,
  endHour = SLEEP_END_HOUR,
) {
  const baseMs = now instanceof Date ? now.getTime() : Number(now);
  if (!Number.isFinite(baseMs)) return 0;
  const startDate = new Date(baseMs);
  if (!isInSleepWindow(startDate, timezone, startHour, endHour)) return 0;

  // Step forward to the start of the next hour until we leave the sleep window (DST-safe).
  const candidate = new Date(baseMs);
  candidate.setUTCMinutes(0, 0, 0);
  for (let h = 1; h <= 24; h += 1) {
    const nextMs = candidate.getTime() + h * 60 * 60 * 1000;
    const nextDate = new Date(nextMs);
    if (!isInSleepWindow(nextDate, timezone, startHour, endHour)) {
      return nextMs;
    }
  }
  return baseMs + 9 * 60 * 60 * 1000;
}

export function shouldSleepNow({
  now,
  scheduleEnabled,
  peekUntilMs = 0,
  stayAwakeUntilMs = 0,
  timezone = 'Europe/London',
  startHour = SLEEP_START_HOUR,
  endHour = SLEEP_END_HOUR,
}) {
  if (!scheduleEnabled) return false;
  if (!isInSleepWindow(now, timezone, startHour, endHour)) return false;
  const nowMs = now.getTime();
  if (nowMs < stayAwakeUntilMs) return false;
  return nowMs >= peekUntilMs;
}

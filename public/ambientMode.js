export const AMBIENT_STORAGE_KEY = 'nottingham_ambient_mode_v1';
export const AMBIENT_TIMEOUT_MS = 60 * 1000;

export function loadAmbientEnabled(storage = globalThis.localStorage) {
  try {
    const raw = storage?.getItem?.(AMBIENT_STORAGE_KEY);
    if (raw === 'false') return false;
    if (raw === 'true') return true;
  } catch {}
  return true;
}

export function saveAmbientEnabled(enabled, storage = globalThis.localStorage) {
  const flag = Boolean(enabled);
  try {
    storage?.setItem?.(AMBIENT_STORAGE_KEY, flag ? 'true' : 'false');
  } catch {}
  return flag;
}

export function shouldEnterAmbient({
  enabled = true,
  activeTab = 'home',
  hasOpenSheet = false,
  hasBreaking = false,
  isSleeping = false,
  idleMs = 0,
  timeoutMs = AMBIENT_TIMEOUT_MS,
} = {}) {
  return Boolean(
    enabled &&
      activeTab === 'home' &&
      !hasOpenSheet &&
      !hasBreaking &&
      !isSleeping &&
      idleMs >= timeoutMs,
  );
}

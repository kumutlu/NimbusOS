export const APPEARANCE_STORAGE_KEY = 'nottingham_appearance_v1';
export const APPEARANCES = Object.freeze(['smart', 'soft', 'glass', 'paper', 'night']);
export const DEFAULT_APPEARANCE = 'smart';

export function normalizeAppearance(raw) {
  if (typeof raw !== 'string') return DEFAULT_APPEARANCE;
  const cleaned = raw.trim().toLowerCase();
  return APPEARANCES.includes(cleaned) ? cleaned : DEFAULT_APPEARANCE;
}

export function isEditorialNewsContext(activeTab, activeApp = 'launcher') {
  return (
    activeTab === 'news' ||
    activeTab === 'world' ||
    activeTab === 'tech' ||
    (activeTab === 'more' && activeApp === 'nottingham')
  );
}

export function resolveEffectiveAppearance({
  appearance = DEFAULT_APPEARANCE,
  activeTab = 'home',
  activeApp = 'launcher',
  isNight = false,
} = {}) {
  const mode = normalizeAppearance(appearance);
  if (mode === 'soft' || mode === 'glass' || mode === 'paper' || mode === 'night') {
    return mode;
  }
  if (isNight) return 'night';
  if (isEditorialNewsContext(activeTab, activeApp)) return 'paper';
  return 'soft';
}

export function loadAppearance(storage = globalThis.localStorage) {
  try {
    const val = storage?.getItem?.(APPEARANCE_STORAGE_KEY);
    return normalizeAppearance(val);
  } catch {
    return DEFAULT_APPEARANCE;
  }
}

export function saveAppearance(value, storage = globalThis.localStorage) {
  const normalized = normalizeAppearance(value);
  try {
    storage?.setItem?.(APPEARANCE_STORAGE_KEY, normalized);
  } catch {}
  return normalized;
}

export function themeColorForAppearance(appearance, isNightMode = false) {
  const mode = appearance === 'smart' ? (isNightMode ? 'night' : 'soft') : normalizeAppearance(appearance);
  if (mode === 'soft') return '#e5e8ec';
  if (mode === 'paper') return isNightMode ? '#e5e0d4' : '#eff2f7';
  if (mode === 'night') return '#171b22';
  return isNightMode ? '#05080f' : '#081422';
}

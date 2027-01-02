export const V4_PREFS_STORAGE_KEY = 'nottingham_prefs_v4';
export const DEVICE_ID_STORAGE_KEY = 'nottingham_device_id_v4';

export const DEVICE_PROFILE_PRESETS = Object.freeze([
  { id: 'kitchen', labelEn: 'Kitchen Tablet', labelTr: 'Mutfak Tableti' },
  { id: 'living', labelEn: 'Living Room Tablet', labelTr: 'Salon Tableti' },
  { id: 'kids', labelEn: "Children's Room Tablet", labelTr: 'Çocuk Odası Tableti' },
  { id: 'office', labelEn: 'Office Tablet', labelTr: 'Çalışma Odası Tableti' },
]);

export const DEFAULT_LOCATIONS = Object.freeze([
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
]);

export const INITIAL_TECH_INTERESTS = Object.freeze([
  'ai',
  'apple',
  'robotics',
  '3dprinting',
  'smarthome',
  'bms',
  'software',
]);

export const INITIAL_MARKET_WATCHLIST = Object.freeze([
  'gbptry',
  'usdtry',
  'eurtry',
  'gbpusd',
  'gold',
  'btc',
  'eth',
  'ftse',
  'sp500',
  'nasdaq',
  'aapl',
  'msft',
  'nvda',
  'tsla',
]);

export const DEFAULT_DND = Object.freeze({
  enabled: true,
  manualActive: false,
  weekdayStart: '22:00',
  weekdayEnd: '07:00',
  weekendStart: '23:00',
  weekendEnd: '08:00',
  allowCritical: true,
  allowedCategories: Object.freeze(['printer']),
  suppressSounds: true,
  suppressBanners: true,
});

export function createDefaultV4Prefs() {
  return {
    version: 4,
    general: {
      deviceProfile: 'kitchen',
      customDeviceName: '',
      lang: 'en',
      units: 'metric', // metric | imperial
    },
    location: {
      homeLocationId: 'gb:nottingham',
      saved: [...DEFAULT_LOCATIONS.map((l) => ({ ...l }))],
      manualTimezone: '',
      useDeviceLocation: false,
      tabOverrides: {
        home: 'home',
        world: 'home',
        weather: 'home',
      },
    },
    appearance: {
      mode: 'smart', // smart | glass | paper | night
      nightMode: 'auto', // auto | night | day
    },
    homeScreen: {
      showFacts: true,
      showTasksShortcut: true,
      visualStyle: 'futuristic', // futuristic | nature
      sceneIntervalSec: 180,
      briefingMorningEnabled: true,
      briefingMorningTime: '07:00',
      briefingEveningEnabled: true,
      briefingEveningTime: '19:00',
    },
    weather: {
      rainProbThreshold: 70,
      windKmhThreshold: 50,
      lowTempC: 2,
      highTempC: 28,
      frostRisk: true,
      showIndoorTemp: true,
      showIndoorHumidity: true,
      indoorSensorId: 'bambulab-humidity',
      indoorDisplayLabel: '',
    },
    news: {
      section: 'all', // all | world | tech
    },
    worldNews: {
      viewMode: 'for_you', // for_you | latest | following
      countries: ['gb', 'tr', 'world'],
      languages: 'both', // en | tr | both
      topics: ['world', 'science', 'space', 'economy', 'environment'],
      disabledSources: [],
    },
    techAi: {
      viewMode: 'for_you', // for_you | latest
      aiOnly: false,
      interests: [...INITIAL_TECH_INTERESTS],
      disabledSources: [],
      favouriteSources: [],
    },
    markets: {
      watchlist: [...INITIAL_MARKET_WATCHLIST],
      baseCurrency: 'GBP',
      range: '1d', // 1d | 5d | 1mo
      pctAlertThreshold: 5,
    },
    notifications: {
      bannersEnabled: true,
      soundsEnabled: false,
      bannerDurationSec: 8,
    },
    liveActivities: {
      bambuEnabled: true,
      completionHoldSec: 15,
    },
    displaySleep: {
      ambientEnabled: true,
      sleepScheduleEnabled: true,
      sleepStartHour: 22,
      sleepEndHour: 7,
      wakeDurationMin: 5,
    },
    dnd: {
      ...DEFAULT_DND,
      allowedCategories: [...DEFAULT_DND.allowedCategories],
    },
    privacy: {
      showGenericFamilyAlertsOnly: true,
    },
    literaryClock: {
      langMode: 'bilingual', // en | tr | bilingual | alternate
      theme: 'follow', // follow | glass | paper | night | library
      showClock: true,
      showDate: true,
      showNav: true,
      showEnvIndicator: true,
      alwaysOn: false,
      screensaverEnabled: false, // disabled by default per user spec
      screensaverTimeoutMin: 5, // 1 | 3 | 5 | 10 | 15 | 30
    },
    widgets: {
      landscape: [
        { id: 'weather', visible: true, size: 'large' },
        { id: 'aqi', visible: true, size: 'medium' },
        { id: 'precipitation', visible: true, size: 'medium' },
        { id: 'bambuPrinter', visible: false, size: 'medium' },
        { id: 'indoorHumidity', visible: false, size: 'medium' },
        { id: 'indoorTemp', visible: false, size: 'small' },
        { id: 'sunTimes', visible: false, size: 'small' },
        { id: 'hourly', visible: false, size: 'large' },
        { id: 'markets', visible: false, size: 'medium' },
        { id: 'worldHeadlines', visible: false, size: 'medium' },
        { id: 'techHeadlines', visible: false, size: 'medium' },
        { id: 'serverHealth', visible: false, size: 'small' },
        { id: 'familyTasks', visible: false, size: 'small' },
        { id: 'calendar', visible: false, size: 'small' },
      ],
      portrait: [
        { id: 'weather', visible: true, size: 'large' },
        { id: 'aqi', visible: true, size: 'medium' },
        { id: 'precipitation', visible: true, size: 'medium' },
        { id: 'bambuPrinter', visible: false, size: 'medium' },
        { id: 'indoorHumidity', visible: false, size: 'medium' },
        { id: 'indoorTemp', visible: false, size: 'small' },
        { id: 'sunTimes', visible: false, size: 'small' },
        { id: 'hourly', visible: false, size: 'large' },
        { id: 'markets', visible: false, size: 'medium' },
        { id: 'worldHeadlines', visible: false, size: 'medium' },
        { id: 'techHeadlines', visible: false, size: 'medium' },
        { id: 'serverHealth', visible: false, size: 'small' },
        { id: 'familyTasks', visible: false, size: 'small' },
        { id: 'calendar', visible: false, size: 'small' },
      ],
    },
  };
}

export function getOrCreateDeviceId(storage = globalThis.localStorage) {
  try {
    const existing = storage?.getItem?.(DEVICE_ID_STORAGE_KEY);
    if (existing && /^[A-Za-z0-9_-]{6,64}$/.test(existing)) return existing;
  } catch {}
  const rand = Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-6);
  const id = `dev_${rand}`;
  try {
    storage?.setItem?.(DEVICE_ID_STORAGE_KEY, id);
  } catch {}
  return id;
}

function deepMerge(defaults, saved) {
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return structuredClone(defaults);
  const out = {};
  for (const [k, defVal] of Object.entries(defaults)) {
    const sVal = saved[k];
    if (sVal === undefined) {
      out[k] = structuredClone(defVal);
    } else if (Array.isArray(defVal)) {
      out[k] = Array.isArray(sVal) ? structuredClone(sVal) : structuredClone(defVal);
    } else if (defVal && typeof defVal === 'object') {
      out[k] = deepMerge(defVal, sVal);
    } else {
      out[k] = sVal;
    }
  }
  return out;
}

export function migrateLegacyV3Prefs(storage = globalThis.localStorage) {
  const defaults = createDefaultV4Prefs();
  if (!storage || typeof storage.getItem !== 'function') return defaults;

  const lang = storage.getItem('nottingham_lang_v1');
  if (lang === 'en' || lang === 'tr') defaults.general.lang = lang;

  const app = storage.getItem('nottingham_appearance_v1');
  if (app && ['smart', 'glass', 'paper', 'night'].includes(app)) defaults.appearance.mode = app;

  const night = storage.getItem('nottingham_night_mode_v1');
  if (night && ['auto', 'night', 'day'].includes(night)) defaults.appearance.nightMode = night;

  const amb = storage.getItem('nottingham_ambient_mode_v1');
  if (amb === 'false') defaults.displaySleep.ambientEnabled = false;
  else if (amb === 'true') defaults.displaySleep.ambientEnabled = true;

  const slp = storage.getItem('nottingham_sleep_schedule_v1');
  if (slp === '0' || slp === 'false') defaults.displaySleep.sleepScheduleEnabled = false;
  else if (slp === '1' || slp === 'true') defaults.displaySleep.sleepScheduleEnabled = true;

  const wk = Number(storage.getItem('nottingham_sleep_wake_min_v1'));
  if ([2, 5, 10, 15].includes(wk)) defaults.displaySleep.wakeDurationMin = wk;

  return defaults;
}

export function loadV4Prefs(storage = globalThis.localStorage) {
  const defaults = migrateLegacyV3Prefs(storage);
  try {
    const raw = storage?.getItem?.(V4_PREFS_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    const merged = deepMerge(defaults, parsed);
    merged.version = 4;
    if (!Array.isArray(merged.location.saved) || merged.location.saved.length === 0) {
      merged.location.saved = [...DEFAULT_LOCATIONS.map((l) => ({ ...l }))];
      merged.location.homeLocationId = 'gb:nottingham';
    }
    return merged;
  } catch {
    return defaults;
  }
}

export function saveV4Prefs(prefs, storage = globalThis.localStorage) {
  try {
    storage?.setItem?.(V4_PREFS_STORAGE_KEY, JSON.stringify(prefs));
    // Keep legacy V3 keys mirrored for smooth rollback compatibility
    storage?.setItem?.('nottingham_lang_v1', prefs.general.lang);
    storage?.setItem?.('nottingham_appearance_v1', prefs.appearance.mode);
    storage?.setItem?.('nottingham_night_mode_v1', prefs.appearance.nightMode);
    storage?.setItem?.('nottingham_ambient_mode_v1', prefs.displaySleep.ambientEnabled ? 'true' : 'false');
    storage?.setItem?.('nottingham_sleep_schedule_v1', prefs.displaySleep.sleepScheduleEnabled ? '1' : '0');
    storage?.setItem?.('nottingham_sleep_wake_min_v1', String(prefs.displaySleep.wakeDurationMin));
  } catch {}
  return prefs;
}

export function resetV4Section(prefs, sectionKey) {
  const defaults = createDefaultV4Prefs();
  if (!Object.prototype.hasOwnProperty.call(defaults, sectionKey)) return prefs;
  return {
    ...prefs,
    [sectionKey]: structuredClone(defaults[sectionKey]),
  };
}

export function getActiveHomeLocation(prefs) {
  const saved = Array.isArray(prefs?.location?.saved) ? prefs.location.saved : DEFAULT_LOCATIONS;
  const match = saved.find((l) => l.id === prefs?.location?.homeLocationId);
  return match || saved[0] || DEFAULT_LOCATIONS[0];
}

export function getEffectiveTimezone(prefs) {
  const manual = typeof prefs?.location?.manualTimezone === 'string' ? prefs.location.manualTimezone.trim() : '';
  if (manual) {
    try {
      new Intl.DateTimeFormat('en-GB', { timeZone: manual });
      return manual;
    } catch {}
  }
  return getActiveHomeLocation(prefs)?.timezone || 'Europe/London';
}

import { renderLiveWorldMap } from './worldMap.js';
import { AQI_EN, AQI_LEVELS, BAMBU_STATES, I18N, WMO_EN, localeFor } from './i18n.js';
import { V4_I18N } from './i18n-v4.js';
import {
  normalizeAppearance,
  resolveEffectiveAppearance,
  themeColorForAppearance,
} from './appearance.js';
import {
  computeStayAwakeUntilMs,
  getWakeDurationMs,
  isInSleepWindow,
  normalizeWakeDurationMin,
  shouldSleepNow,
} from './sleepSchedule.js';
import {
  AMBIENT_TIMEOUT_MS,
  shouldEnterAmbient,
} from './ambientMode.js';
import {
  createDefaultV4Prefs,
  getActiveHomeLocation,
  getEffectiveTimezone,
  getOrCreateDeviceId,
  loadV4Prefs,
  resetV4Section,
  saveV4Prefs,
} from './deviceStore.js';
import { isDndActive, isInQuietHours, shouldShowBanner } from './dnd.js';
import { filterAndRankTechNews, filterAndRankWorldNews, mergeNewsFeeds } from './personalisation.js';
import { WIDGET_REGISTRY, moveWidget, setWidgetSize, toggleWidgetVisibility } from './widgets.js';
import { buildBriefing, detectDueBriefing, dismissBriefingKey } from './briefing.js';
import { renderSettingsDetail, renderSettingsNav } from './settingsUi.js';
import {
  LITERARY_LANG_MODES,
  LITERARY_THEMES,
  computeHomeQuoteFontPx,
  computeQuoteFontPx,
  dayOfYearIndex,
  formatLocalTimeParts,
  loadLiteraryDatabase,
  msUntilNextMinute,
  resolveEffectiveClockLang,
  resolveEffectiveClockTheme,
  selectHomeQuoteForMinute,
  selectQuoteForMinute,
  shouldActivateScreensaver,
  splitQuoteByTimeExpression,
} from './literaryClock.js';
import {
  buildCacheBustUrl,
  cleanCacheBustUrl,
  shouldAutoReload,
} from './versionGuard.js';
import {
  DEFAULT_INDOOR_SENSOR_ID,
  buildIndoorGraphSvg,
  formatIndoorHumidity,
  formatIndoorTemp,
  formatLiteraryEnvSummary,
  getIndoorDisplayLabel,
  listAvailableClimateSensors,
  resolveIndoorReading,
} from './indoorClimate.js';

const FUTURISTIC_SCENES_LIGHT = [
  { proxyUrl: '/art/futuristic-light-01.jpg', title: 'Zen Stones', source: 'NimbusOS Studio' },
  { proxyUrl: '/art/futuristic-light-02.jpg', title: 'Frosted Torus', source: 'NimbusOS Studio' },
  { proxyUrl: '/art/futuristic-light-03.jpg', title: 'Alabaster & Amber', source: 'NimbusOS Studio' },
  { proxyUrl: '/art/futuristic-light-04.jpg', title: 'Ceramic Vessel', source: 'NimbusOS Studio' },
  { proxyUrl: '/art/futuristic-light-05.jpg', title: 'Glass Pebbles', source: 'NimbusOS Studio' },
  { proxyUrl: '/art/futuristic-light-06.jpg', title: 'Travertine Arch', source: 'NimbusOS Studio' },
];
const FUTURISTIC_SCENES_DARK = [
  { proxyUrl: '/art/futuristic-dark-01.jpg', title: 'Obsidian Zen', source: 'NimbusOS Studio' },
  { proxyUrl: '/art/futuristic-dark-02.jpg', title: 'Smoked Torus', source: 'NimbusOS Studio' },
  { proxyUrl: '/art/futuristic-dark-03.jpg', title: 'Basalt Moon', source: 'NimbusOS Studio' },
  { proxyUrl: '/art/futuristic-dark-04.jpg', title: 'Slate Prisms', source: 'NimbusOS Studio' },
];

const WEATHER_POLL_MS = 5 * 60 * 1000;
const BREAKING_POLL_MS = 90 * 1000;
const NEWS_POLL_MS = 4 * 60 * 1000;
const MARKETS_POLL_MS = 2 * 60 * 1000;
const LIVE_WORLD_POLL_MS = 60 * 1000;
const HOME_POLL_MS = 60 * 1000;
const SYSTEM_POLL_MS = 30 * 1000;
const NOTTINGHAM_POLL_MS = 5 * 60 * 1000;
const DISCOVER_POLL_MS = 60 * 60 * 1000;
const FALLBACK_POLL_MS = 15 * 1000;
const SCENE_INTERVAL_MS = 180 * 1000;
const FACT_INTERVAL_MS = 24 * 1000;
const SEEN_TTL_MS = 24 * 60 * 60 * 1000;
const RING_CIRCUMFERENCE = 2 * Math.PI * 9.5; // ~59.69

const STORAGE_KEYS = {
  sleepStayAwakeUntil: 'nottingham_sleep_stay_awake_until_v1',
  seenBreaking: 'nottingham_seen_breaking_v1',
  bambuHumidityAlert: 'nottingham_bambu_humidity_alert_v1',
};

const prefs = loadV4Prefs();
const deviceId = getOrCreateDeviceId();

function persistPrefs() {
  saveV4Prefs(prefs);
}

function loadHumidityAlertConfig() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEYS.bambuHumidityAlert) || 'null');
    if (parsed && typeof parsed === 'object') {
      const thr = typeof parsed.threshold === 'number' && Number.isFinite(parsed.threshold)
        ? Math.max(20, Math.min(90, Math.round(parsed.threshold)))
        : 55;
      return { enabled: parsed.enabled !== false, threshold: thr };
    }
  } catch {}
  return { enabled: true, threshold: 55 };
}

function saveHumidityAlertConfig(cfg) {
  try {
    localStorage.setItem(STORAGE_KEYS.bambuHumidityAlert, JSON.stringify({
      enabled: Boolean(cfg.enabled),
      threshold: Math.max(20, Math.min(90, Math.round(cfg.threshold))),
    }));
  } catch {}
}

function loadStayAwakeUntil() {
  try {
    const raw = Number(localStorage.getItem(STORAGE_KEYS.sleepStayAwakeUntil) || '0');
    return Number.isFinite(raw) && raw > Date.now() ? raw : 0;
  } catch { return 0; }
}
function saveStayAwakeUntil(ts) {
  try {
    if (ts > Date.now()) localStorage.setItem(STORAGE_KEYS.sleepStayAwakeUntil, String(ts));
    else localStorage.removeItem(STORAGE_KEYS.sleepStayAwakeUntil);
  } catch {}
}

const el = {
  stage: document.getElementById('stage'),
  sceneA: document.getElementById('scene-a'),
  sceneB: document.getElementById('scene-b'),
  themeColorMeta: document.querySelector('meta[name="theme-color"]'),
  appearanceBtns: [...document.querySelectorAll('[data-appearance]')],

  // Topbar
  homeLocationChip: document.getElementById('home-location-chip'),
  homeLocationName: document.getElementById('home-location-name'),
  connectionAlertPill: document.getElementById('connection-alert-pill'),
  connectionAlertText: document.getElementById('connection-alert-text'),
  homeQuekiShortcut: document.getElementById('home-queki-shortcut'),
  familyQuekiHero: document.getElementById('family-queki-hero'),
  sleepMoonChip: document.getElementById('sleep-moon-chip'),
  sleepPopover: document.getElementById('sleep-popover'),
  sleepPopoverStatus: document.getElementById('sleep-popover-status'),
  sleepStayAwakeBtn: document.getElementById('sleep-stay-awake-btn'),
  sleepNowBtn: document.getElementById('sleep-now-btn'),
  notifBellBtn: document.getElementById('notif-bell-btn'),
  notifBadge: document.getElementById('notif-badge'),
  notifBadgesAll: [...document.querySelectorAll('.js-notif-badge')],
  dndToggleBtns: [...document.querySelectorAll('[data-toggle-dnd]')],
  feedNotifBtns: [...document.querySelectorAll('[data-open-notif]')],
  feedSettingsBtns: [...document.querySelectorAll('[data-open-settings]')],
  settingsToggle: document.getElementById('settings-toggle'),
  settingsBackBtnLabel: document.querySelector('#settings-back-btn span'),
  moreSettingsBtn: document.getElementById('more-settings-btn'),
  moreBriefingBtn: document.getElementById('more-briefing-btn'),

  // Dynamic Island Live Activity
  islandCapsule: document.getElementById('live-activity-capsule'),
  islandIcon: document.getElementById('island-icon'),
  islandRingSvg: document.getElementById('island-ring-svg'),
  islandRingFg: document.getElementById('island-ring-fg'),
  islandPrimary: document.getElementById('island-primary'),
  islandSecondary: document.getElementById('island-secondary'),
  islandExpanded: document.getElementById('live-activity-expanded'),
  islandExpandedContent: document.getElementById('island-expanded-content'),

  // Notification Banner
  notifBanner: document.getElementById('notif-banner'),
  notifBannerIcon: document.getElementById('notif-banner-icon'),
  notifBannerTitle: document.getElementById('notif-banner-title'),
  notifBannerTime: document.getElementById('notif-banner-time'),
  notifBannerBody: document.getElementById('notif-banner-body'),
  notifBannerDismiss: document.getElementById('notif-banner-dismiss'),

  // Notification Centre
  notifCentre: document.getElementById('notif-centre'),
  notifCentreTitle: document.getElementById('notif-centre-title'),
  notifPrefsBtn: document.getElementById('notif-prefs-btn'),
  notifCloseBtn: document.getElementById('notif-close-btn'),
  notifFilterAll: document.getElementById('notif-filter-all'),
  notifFilterUnread: document.getElementById('notif-filter-unread'),
  notifMarkAll: document.getElementById('notif-mark-all'),
  notifClearAll: document.getElementById('notif-clear-all'),
  notifList: document.getElementById('notif-list'),

  // Briefing
  briefingCard: document.getElementById('briefing-card'),
  briefingSub: document.getElementById('briefing-sub'),
  briefingTitle: document.getElementById('briefing-title'),
  briefingList: document.getElementById('briefing-list'),
  briefingDismiss: document.getElementById('briefing-dismiss'),

  // Breaking
  breakingBand: document.getElementById('breaking-band'),
  breakingSource: document.getElementById('breaking-source'),
  breakingTime: document.getElementById('breaking-time'),
  breakingTitle: document.getElementById('breaking-title'),
  breakingProgress: document.getElementById('breaking-progress'),
  breakingDismiss: document.getElementById('breaking-dismiss'),

  // Home
  homeCanvas: document.getElementById('home-canvas'),
  homePhotoStage: document.getElementById('home-photo-stage'),
  homeScenePrev: document.getElementById('home-scene-prev'),
  homeSceneNext: document.getElementById('home-scene-next'),
  cardSceneA: document.getElementById('home-card-scene-a'),
  cardSceneB: document.getElementById('home-card-scene-b'),
  dialHourHand: document.getElementById('dial-hour-hand'),
  dialMinHand: document.getElementById('dial-min-hand'),
  clockHm: document.getElementById('clock-hm'),
  clockDate: document.getElementById('clock-date'),
  homeLitQuote: document.getElementById('home-lit-quote'),
  homeLitText: document.getElementById('home-lit-text'),
  homeLitAttr: document.getElementById('home-lit-attr'),
  telemetryCard: document.getElementById('telemetry-card'),
  extraWidgetsGrid: document.getElementById('extra-widgets-grid'),
  weatherWidgetBtn: document.getElementById('weather-widget-btn'),
  weatherOutdoorTrigger: document.getElementById('weather-outdoor-trigger'),
  weatherOutdoorEyebrow: document.getElementById('weather-outdoor-eyebrow'),
  weatherIndoorDivider: document.getElementById('weather-indoor-divider'),
  weatherIndoorTrigger: document.getElementById('weather-indoor-trigger'),
  indoorWidgetLabel: document.getElementById('indoor-widget-label'),
  indoorStaleDot: document.getElementById('indoor-stale-dot'),
  indoorTempValue: document.getElementById('indoor-temp-value'),
  indoorHumRow: document.getElementById('indoor-hum-row'),
  indoorHumValue: document.getElementById('indoor-hum-value'),
  indoorHumWord: document.getElementById('indoor-hum-word'),
  aqiWidgetBtn: document.getElementById('aqi-widget-btn'),
  precipWidgetBtn: document.getElementById('precip-widget-btn'),
  weatherIcon: document.getElementById('weather-icon'),
  tempValue: document.getElementById('temp-value'),
  weatherCondition: document.getElementById('weather-condition'),
  feelsValue: document.getElementById('feels-value'),
  humidityValue: document.getElementById('humidity-value'),
  windValue: document.getElementById('wind-value'),
  aqiValue: document.getElementById('aqi-value'),
  aqiBadge: document.getElementById('aqi-badge'),
  aqiScaleDot: document.getElementById('aqi-scale-dot'),
  pm25Value: document.getElementById('pm25-value'),
  precipValue: document.getElementById('precip-value'),
  precipProb: document.getElementById('precip-prob'),
  precipMiniChart: document.getElementById('precip-mini-chart'),
  homePhotoCredit: document.getElementById('home-photo-credit'),

  // Sheets & Settings App
  sheetBackdrop: document.getElementById('sheet-backdrop'),
  settingsSheet: document.getElementById('settings-sheet'),
  settingsLayout: document.getElementById('settings-layout'),
  settingsBackBtn: document.getElementById('settings-back-btn'),
  settingsSearch: document.getElementById('settings-search'),
  settingsNav: document.getElementById('settings-nav'),
  settingsDetail: document.getElementById('settings-detail'),
  settingsClose: document.getElementById('settings-close'),

  // Widget Editor
  widgetEditorSheet: document.getElementById('widget-editor-sheet'),
  widgetEditorTitle: document.getElementById('widget-editor-title'),
  widgetEditorSub: document.getElementById('widget-editor-sub'),
  widgetEditorClose: document.getElementById('widget-editor-close'),
  weOrientLand: document.getElementById('we-orient-land'),
  weOrientPort: document.getElementById('we-orient-port'),
  weRestoreBtn: document.getElementById('we-restore-btn'),
  widgetEditorList: document.getElementById('widget-editor-list'),

  // Weather / AQI / Article Sheets
  weatherSheet: document.getElementById('weather-sheet'),
  weatherSheetSub: document.getElementById('weather-sheet-sub'),
  weatherSheetClose: document.getElementById('weather-sheet-close'),
  weatherSheetHero: document.getElementById('weather-sheet-hero'),
  weatherHourlyList: document.getElementById('weather-hourly-list'),
  weatherSheetMeta: document.getElementById('weather-sheet-meta'),
  aqiSheet: document.getElementById('aqi-sheet'),
  aqiSheetClose: document.getElementById('aqi-sheet-close'),
  aqiSheetHero: document.getElementById('aqi-sheet-hero'),
  aqiSheetLegend: document.getElementById('aqi-sheet-legend'),
  aqiSheetMeta: document.getElementById('aqi-sheet-meta'),
  indoorSheet: document.getElementById('indoor-sheet'),
  indoorSheetTitle: document.getElementById('indoor-sheet-title'),
  indoorSheetSub: document.getElementById('indoor-sheet-sub'),
  indoorSheetStatus: document.getElementById('indoor-sheet-status'),
  indoorSheetClose: document.getElementById('indoor-sheet-close'),
  indoorSheetHero: document.getElementById('indoor-sheet-hero'),
  indoorTempGraphTitle: document.getElementById('indoor-temp-graph-title'),
  indoorTempMinmax: document.getElementById('indoor-temp-minmax'),
  indoorTempGraph: document.getElementById('indoor-temp-graph'),
  indoorHumGraphTitle: document.getElementById('indoor-hum-graph-title'),
  indoorHumMinmax: document.getElementById('indoor-hum-minmax'),
  indoorHumGraph: document.getElementById('indoor-hum-graph'),
  indoorSheetMeta: document.getElementById('indoor-sheet-meta'),
  litEnvStrip: document.getElementById('lit-env-strip'),
  articleSheet: document.getElementById('article-sheet'),
  articleSheetClose: document.getElementById('article-sheet-close'),
  articleSheetSource: document.getElementById('article-sheet-source'),
  articleSheetTime: document.getElementById('article-sheet-time'),
  articleSheetImg: document.getElementById('article-sheet-img'),
  articleSheetTitle: document.getElementById('article-sheet-title'),
  articleSheetBody: document.getElementById('article-sheet-body'),
  articleSheetLink: document.getElementById('article-sheet-link'),

  // Sleep curtain
  sleepCurtain: document.getElementById('sleep-curtain'),
  sleepCurtainClock: document.getElementById('sleep-curtain-clock'),
  sleepCurtainHint: document.getElementById('sleep-curtain-hint'),

  // Tabs
  viewHome: document.getElementById('view-home'),
  viewNews: document.getElementById('view-news'),
  viewMarkets: document.getElementById('view-markets'),
  viewLiterary: document.getElementById('view-literary'),
  viewMore: document.getElementById('view-more'),
  tabbarIndicator: document.getElementById('tabbar-indicator'),
  tabButtons: [...document.querySelectorAll('.tab-btn')],
  tabNewsDot: document.getElementById('tab-news-dot'),

  // Literary Clock
  litBackBtn: document.getElementById('lit-back-btn'),
  litBackLabel: document.getElementById('lit-back-label'),
  litDate: document.getElementById('lit-date'),
  litMetaSep: document.getElementById('lit-meta-sep'),
  litClock: document.getElementById('lit-clock'),
  litFallbackBar: document.getElementById('lit-fallback-bar'),
  litFallbackTime: document.getElementById('lit-fallback-time'),
  litFallbackNote: document.getElementById('lit-fallback-note'),
  litContent: document.getElementById('lit-content'),
  litQuotePrimary: document.getElementById('lit-quote-primary'),
  litBilingualDivider: document.getElementById('lit-bilingual-divider'),
  litLangTag: document.getElementById('lit-lang-tag'),
  litQuoteSecondary: document.getElementById('lit-quote-secondary'),
  litTranslationNote: document.getElementById('lit-translation-note'),
  litAttribution: document.getElementById('lit-attribution'),
  litBook: document.getElementById('lit-book'),
  litAuthor: document.getElementById('lit-author'),
  litYear: document.getElementById('lit-year'),
  litControls: document.getElementById('lit-controls'),
  litNextBtn: document.getElementById('lit-next-btn'),
  litNextLabel: document.getElementById('lit-next-label'),
  litThemeBtn: document.getElementById('lit-theme-btn'),
  litThemeLabel: document.getElementById('lit-theme-label'),
  litLangBtn: document.getElementById('lit-lang-btn'),
  litLangLabel: document.getElementById('lit-lang-label'),
  litSaverHint: document.getElementById('lit-saver-hint'),

  // Unified News & Markets
  newsDate: document.getElementById('news-date'),
  newsUpdated: document.getElementById('news-updated'),
  newsRefresh: document.getElementById('news-refresh'),
  newsPrefsBtn: document.getElementById('news-prefs-btn'),
  newsSectionBtns: [...document.querySelectorAll('[data-news-section]')],
  newsModeBtns: [...document.querySelectorAll('[data-news-mode]')],
  newsModeFollowing: document.getElementById('news-mode-following'),
  newsFilterAi: document.getElementById('news-filter-ai'),
  newsBanner: document.getElementById('news-banner'),
  newsBreakingWrap: document.getElementById('news-breaking-wrap'),
  newsBreakingList: document.getElementById('news-breaking-list'),
  newsList: document.getElementById('news-list'),
  newsScroll: document.querySelector('#view-news .feed-scroll'),
  marketsUpdated: document.getElementById('markets-updated'),
  marketsRefresh: document.getElementById('markets-refresh'),
  marketsRangeBtns: [...document.querySelectorAll('[data-market-range]')],
  marketsWatchlistBtn: document.getElementById('markets-watchlist-btn'),
  marketsBanner: document.getElementById('markets-banner'),
  marketsGrid: document.getElementById('markets-grid'),

  // More & Sub-apps
  appTiles: [...document.querySelectorAll('.app-tile')],
  backBtns: [...document.querySelectorAll('.back-btn')],
  subPanes: {
    launcher: document.getElementById('more-launcher'),
    nottingham: document.getElementById('app-nottingham'),
    liveworld: document.getElementById('app-liveworld'),
    home: document.getElementById('app-home'),
    family: document.getElementById('app-family'),
    discover: document.getElementById('app-discover'),
    system: document.getElementById('app-system'),
  },
  nottUpdated: document.getElementById('nott-updated'),
  nottRefresh: document.getElementById('nott-refresh'),
  nottBanner: document.getElementById('nott-banner'),
  nottList: document.getElementById('nott-list'),
  nottFilterBtns: [...document.querySelectorAll('[data-nott-filter]')],
  liveworldUpdated: document.getElementById('liveworld-updated'),
  liveworldRefresh: document.getElementById('liveworld-refresh'),
  liveworldSvg: document.getElementById('liveworld-svg'),
  liveworldSelBody: document.getElementById('liveworld-selection-body'),
  liveworldSummary: document.getElementById('liveworld-summary'),
  mapModeUk: document.getElementById('map-mode-uk'),
  mapModeWorld: document.getElementById('map-mode-world'),
  layerPlanes: document.getElementById('layer-planes'),
  layerQuakes: document.getElementById('layer-quakes'),
  layerIss: document.getElementById('layer-iss'),
  homeUpdated: document.getElementById('home-updated'),
  homeRefresh: document.getElementById('home-refresh'),
  homeList: document.getElementById('home-list'),
  familyUpdated: document.getElementById('family-updated'),
  familyRefresh: document.getElementById('family-refresh'),
  familyPrivacy: document.getElementById('family-privacy'),
  familyList: document.getElementById('family-list'),
  discoverUpdated: document.getElementById('discover-updated'),
  discoverRefresh: document.getElementById('discover-refresh'),
  discoverInvention: document.getElementById('discover-invention'),
  discoverFactText: document.getElementById('discover-fact-text'),
  discoverNextFact: document.getElementById('discover-next-fact'),
  discoverHistoryList: document.getElementById('discover-history-list'),
  systemUpdated: document.getElementById('system-updated'),
  systemRefresh: document.getElementById('system-refresh'),
  systemOverview: document.getElementById('system-overview'),
  systemServices: document.getElementById('system-services'),
  systemPihole: document.getElementById('system-pihole'),
  tileSubSystem: document.getElementById('tile-sub-system'),
  tileSubLiveworld: document.getElementById('tile-sub-liveworld'),
  tileSubNottingham: document.getElementById('tile-sub-nottingham'),
};

const state = {
  activeTab: 'home',
  activeApp: 'launcher',
  isAmbient: false,
  // Literary Clock state
  litDb: null,
  litLoading: false,
  litLastMinuteKey: null,
  litQuoteOffset: 0,
  litMinuteTimer: null,
  litSwapTimer: null,
  litIsScreensaver: false,
  preScreensaverTab: 'home',
  literaryReturnTab: 'home',
  homeLitMinuteKey: null,
  homeLitFadeTimer: null,
  lastInteractionMs: Date.now(),
  stayAwakeUntilMs: loadStayAwakeUntil(),
  isSleeping: false,
  sleepPeekUntilMs: 0,
  openSheet: null, // null | 'settings' | 'weather' | 'aqi' | 'article' | 'notif' | 'widgets' | 'briefing'
  settingsCat: 'general',
  settingsSearch: '',
  widgetEditorOrient: 'landscape',
  locSearchState: { query: '', results: [], searched: false },
  lastIsDay: null,
  wakeLock: null,
  keepAwake: false,
  activeSceneLayer: 'a',
  activeCardLayer: 'a',
  scenes: [],
  sceneIndex: -1,
  artIndex: 0,
  lastArtPool: null,
  sceneTimer: null,
  currentSceneCategory: null,
  currentPhotoCredit: '—',
  facts: [],
  factIndex: -1,
  factTimer: null,
  discoverFactIdx: 0,
  breakingQueue: [],
  breakingActive: false,
  breakingTimer: null,
  breakingDisplayMs: 60_000,
  activeBreakingItems: [],
  bbcStatusText: '',
  // V4 Notifications & Live Activities
  notifications: [],
  unreadCount: 0,
  notifFilter: 'all',
  bannerQueue: [],
  bannerActive: false,
  bannerTimer: null,
  serverRules: null,
  activities: { bambu: null },
  islandExpanded: false,
  sseSource: null,
  sseConnected: false,
  serverUnreachable: false,
  activeBriefingKey: null,
  // Data payloads
  lastWeatherPayload: null,
  weatherRetryTimer: null,
  weatherFastRetries: 0,
  worldPayload: null,
  techPayload: null,
  marketsPayload: null,
  nottPayload: null,
  nottFilter: 'all',
  liveWorldPayload: null,
  mapMode: 'uk',
  mapLayers: { aircraft: true, earthquakes: true, iss: true },
  mapSelectedKey: null,
  homePayload: null,
  familyPayload: null,
  discoverPayload: null,
  systemPayload: null,
  lastFetched: {
    world: 0, tech: 0, markets: 0, nottingham: 0, liveworld: 0, discover: 0, system: 0,
  },
};

function lang() { return prefs.general.lang === 'tr' ? 'tr' : 'en'; }
function t() { return I18N[lang()] || I18N.en; }
function v4() { return V4_I18N[lang()] || V4_I18N.en; }
function tz() { return getEffectiveTimezone(prefs); }

function getFormatters() {
  const loc = localeFor(lang());
  const zone = tz();
  return {
    hm: new Intl.DateTimeFormat(loc, { timeZone: zone, hour: '2-digit', minute: '2-digit', hour12: false }),
    date: new Intl.DateTimeFormat(loc, { timeZone: zone, weekday: 'long', day: 'numeric', month: 'long' }),
    ts: new Intl.DateTimeFormat(loc, { timeZone: zone, hour: '2-digit', minute: '2-digit', hour12: false }),
    shortDt: new Intl.DateTimeFormat(loc, { timeZone: zone, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }),
    loc,
  };
}
let fmt = getFormatters();

const FACT_ICONS = {
  space: '<svg class="ui-svg ui-svg-xs" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M4.5 16.5c-1.5-2.6 1.5-7 6.5-9.8s10.2-2.7 11.7 0-1.5 7-6.5 9.8-10.2 2.7-11.7 0Z"/></svg>',
  nature: '<svg class="ui-svg ui-svg-xs" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20c4.5-2.5 7-7 7-13-5.5 0-10.5 3-13 8.5L5 20"/><path d="M5 20c3-4 6.5-7 10.5-9.5"/></svg>',
  nottingham: '<svg class="ui-svg ui-svg-xs" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s7-5.5 7-11a7 7 0 1 0-14 0c0 5.5 7 11 7 11Z"/><circle cx="12" cy="10" r="2"/></svg>',
  default: '<svg class="ui-svg ui-svg-xs" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l2.2 5.4L20 10.6l-4.4 3.8 1.4 5.6L12 17l-5 3 1.4-5.6L4 10.6l5.8-2.2L12 3Z"/></svg>',
};

function factIconForCategory(cat) {
  const s = String(cat || '').toLowerCase();
  if (s.includes('uzay') || s.includes('space')) return FACT_ICONS.space;
  if (s.includes('doğa') || s.includes('nature')) return FACT_ICONS.nature;
  if (s.includes('nottingham')) return FACT_ICONS.nottingham;
  return FACT_ICONS.default;
}

function weatherSvg(icon) {
  switch (icon) {
    case 'sun': return `<svg viewBox="0 0 64 64" fill="none"><defs><radialGradient id="wsun" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="#fff3b0"/><stop offset="65%" stop-color="#fbbf24"/><stop offset="100%" stop-color="#f59e0b"/></radialGradient></defs><circle class="w-sun-glow" cx="32" cy="32" r="22" fill="#fbbf24" fill-opacity="0.22"/><circle cx="32" cy="32" r="14" fill="url(#wsun)"/></svg>`;
    case 'moon': return `<svg viewBox="0 0 64 64" fill="none"><defs><linearGradient id="wmoon" x1="18" y1="14" x2="48" y2="48" gradientUnits="userSpaceOnUse"><stop offset="0%" stop-color="#f8fafc"/><stop offset="65%" stop-color="#dbeafe"/><stop offset="100%" stop-color="#93c5fd"/></linearGradient></defs><circle class="w-sun-glow" cx="32" cy="32" r="20" fill="#93c5fd" fill-opacity="0.14"/><path d="M40.5 41.2A14.5 14.5 0 0 1 22.8 23.5a14.6 14.6 0 0 1 2.7-8.4A15 15 0 1 0 48.9 38.5a14.5 14.5 0 0 1-8.4 2.7Z" fill="url(#wmoon)"/><circle cx="44" cy="19" r="1.8" fill="#e0f2fe"/><circle cx="49" cy="26" r="1.2" fill="#bfdbfe"/></svg>`;
    case 'partly-cloudy-night': return `<svg viewBox="0 0 64 64" fill="none"><defs><linearGradient id="wpmoon" x1="14" y1="12" x2="36" y2="34" gradientUnits="userSpaceOnUse"><stop offset="0%" stop-color="#f8fafc"/><stop offset="100%" stop-color="#93c5fd"/></linearGradient><linearGradient id="wpncl" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#e2e8f0"/><stop offset="100%" stop-color="#94a3b8"/></linearGradient></defs><path d="M31 28a9.5 9.5 0 0 1-11.6-11.6 9.5 9.5 0 0 1 1.8-5.4 9.8 9.8 0 1 0 15.2 15.2 9.4 9.4 0 0 1-5.4 1.8Z" fill="url(#wpmoon)"/><path class="w-cloud-drift" d="M18 46h28a9 9 0 0 0 1.6-17.86A12.5 12.5 0 0 0 24 26.8 8 8 0 0 0 18 46Z" fill="url(#wpncl)"/></svg>`;
    case 'partly-cloudy': return `<svg viewBox="0 0 64 64" fill="none"><defs><radialGradient id="wpc" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="#fde68a"/><stop offset="100%" stop-color="#f59e0b"/></radialGradient><linearGradient id="wcl" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#ffffff"/><stop offset="100%" stop-color="#cbd5e1"/></linearGradient></defs><circle class="w-sun-glow" cx="25" cy="24" r="11" fill="url(#wpc)"/><path class="w-cloud-drift" d="M18 46h28a9 9 0 0 0 1.6-17.86A12.5 12.5 0 0 0 24 26.8 8 8 0 0 0 18 46Z" fill="url(#wcl)"/></svg>`;
    case 'drizzle':
    case 'rain': return `<svg viewBox="0 0 64 64" fill="none"><defs><linearGradient id="wrcl" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#f1f5f9"/><stop offset="100%" stop-color="#94a3b8"/></linearGradient></defs><path class="w-cloud-drift" d="M16 37h30a9 9 0 0 0 1.5-17.88A12 12 0 0 0 24.5 17.5 8 8 0 0 0 16 37Z" fill="url(#wrcl)"/><g stroke="#38bdf8" stroke-width="3" stroke-linecap="round"><line class="w-rain-drop" x1="22" y1="43" x2="20" y2="51"/><line class="w-rain-drop d2" x1="32" y1="44" x2="30" y2="53"/><line class="w-rain-drop d3" x1="42" y1="43" x2="40" y2="51"/></g></svg>`;
    case 'heavy-rain': return `<svg viewBox="0 0 64 64" fill="none"><defs><linearGradient id="whrcl" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#cbd5e1"/><stop offset="100%" stop-color="#64748b"/></linearGradient></defs><path class="w-cloud-drift" d="M16 35h30a9 9 0 0 0 1.5-17.88A12 12 0 0 0 24.5 15.5 8 8 0 0 0 16 35Z" fill="url(#whrcl)"/><g stroke="#0ea5e9" stroke-width="3.2" stroke-linecap="round"><line class="w-rain-drop" x1="20" y1="41" x2="17" y2="53"/><line class="w-rain-drop d2" x1="29" y1="42" x2="26" y2="54"/><line class="w-rain-drop d3" x1="38" y1="41" x2="35" y2="53"/><line class="w-rain-drop" x1="46" y1="42" x2="43" y2="54"/></g></svg>`;
    case 'sleet':
    case 'snow': return `<svg viewBox="0 0 64 64" fill="none"><defs><linearGradient id="wsncl" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#f8fafc"/><stop offset="100%" stop-color="#cbd5e1"/></linearGradient></defs><path class="w-cloud-drift" d="M16 36h30a9 9 0 0 0 1.5-17.88A12 12 0 0 0 24.5 16.5 8 8 0 0 0 16 36Z" fill="url(#wsncl)"/><circle class="w-snow-flake" cx="22" cy="46" r="3" fill="#e0f2fe"/><circle class="w-snow-flake s2" cx="32" cy="50" r="3" fill="#e0f2fe"/><circle class="w-snow-flake s3" cx="42" cy="46" r="3" fill="#e0f2fe"/></svg>`;
    case 'fog': return `<svg viewBox="0 0 64 64" fill="none"><g stroke="#cbd5e1" stroke-width="4" stroke-linecap="round"><line class="w-cloud-drift" x1="12" y1="24" x2="52" y2="24"/><line x1="16" y1="34" x2="48" y2="34" stroke-opacity="0.82"/><line class="w-cloud-drift" x1="10" y1="44" x2="46" y2="44" stroke-opacity="0.64"/></g></svg>`;
    case 'storm': return `<svg viewBox="0 0 64 64" fill="none"><defs><linearGradient id="wstcl" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#94a3b8"/><stop offset="100%" stop-color="#475569"/></linearGradient></defs><path class="w-cloud-drift" d="M16 36h30a9 9 0 0 0 1.5-17.88A12 12 0 0 0 24.5 16.5 8 8 0 0 0 16 36Z" fill="url(#wstcl)"/><path d="M34 34 24 46h7l-3 11 13-15h-7l4-8h-4Z" fill="#facc15"/></svg>`;
    default: return `<svg viewBox="0 0 64 64" fill="none"><defs><linearGradient id="wdef" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#f8fafc"/><stop offset="100%" stop-color="#b8c7dc"/></linearGradient></defs><path class="w-cloud-drift" d="M16 44h32a9.5 9.5 0 0 0 1.8-18.84A12.5 12.5 0 0 0 25 23.5 8.5 8.5 0 0 0 16 44Z" fill="url(#wdef)"/></svg>`;
  }
}

function resolveWeatherIcon(baseIcon, isoTime, isDayOverride = null) {
  let night = false;
  if (isDayOverride === false) night = true;
  else if (isDayOverride === true) night = false;
  else if (typeof isoTime === 'string' && isoTime.length >= 13) {
    const hr = Number(isoTime.slice(11, 13));
    if (Number.isFinite(hr)) night = hr < 7 || hr >= 20;
  }
  if (night && baseIcon === 'sun') return 'moon';
  if (night && baseIcon === 'partly-cloudy') return 'partly-cloudy-night';
  return baseIcon || 'cloud';
}

function formatTemp(celsius) {
  if (typeof celsius !== 'number' || !Number.isFinite(celsius)) return '—';
  if (prefs.general.units === 'imperial') return `${Math.round((celsius * 9) / 5 + 32)}°`;
  return `${Math.round(celsius)}°`;
}

function formatWind(kmh) {
  if (typeof kmh !== 'number' || !Number.isFinite(kmh)) return '—';
  if (prefs.general.units === 'imperial') return `${Math.round(kmh * 0.621371)} mph`;
  return `${Math.round(kmh)} ${t().windUnit}`;
}

function safeExternalUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!/^https?:\/\//i.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : null;
  } catch { return null; }
}

function safeNewsImageUrl(rawUrl) {
  const safe = safeExternalUrl(rawUrl);
  if (!safe || !safe.startsWith('https://')) return null;
  try {
    const host = new URL(safe).hostname.toLowerCase();
    if (!host || !host.includes('.') || host === 'localhost') return null;
    if (/^(127\.|10\.|192\.168\.|169\.254\.)/.test(host)) return null;
    if (/\.svg(?:$|[?#])/i.test(safe)) return null;
    return safe;
  } catch { return null; }
}

function formatRelativeTime(isoString) {
  const d = t();
  if (!isoString) return d.noDate;
  const ms = Date.parse(isoString);
  if (!Number.isFinite(ms)) return d.noDate;
  const diffMin = Math.floor((Date.now() - ms) / 60_000);
  if (diffMin < 1) return d.relativeJustNow;
  if (diffMin < 60) return d.relativeMin(diffMin);
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return d.relativeHour(diffHours);
  return fmt.shortDt.format(new Date(ms));
}

function formatNumber(val, decimals = 1) {
  if (typeof val !== 'number' || !Number.isFinite(val)) return '—';
  return val.toLocaleString(fmt.loc, { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

function formatApiClock(isoLike) {
  if (typeof isoLike !== 'string' || !isoLike) return '—';
  const localMatch = isoLike.match(/^\d{4}-\d{2}-\d{2}T(\d{2}:\d{2})$/);
  if (localMatch) return localMatch[1];
  const parsed = Date.parse(isoLike);
  if (!Number.isFinite(parsed)) return '—';
  return fmt.ts.format(new Date(parsed));
}

function formatPercent(val, decimals = 0) {
  if (typeof val !== 'number' || !Number.isFinite(val)) return '—';
  const num = formatNumber(val, decimals);
  return lang() === 'tr' ? `%${num}` : `${num}%`;
}

function formatBytesGb(bytes) {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes)) return '—';
  return `${(bytes / (1024 ** 3)).toLocaleString(fmt.loc, { maximumFractionDigits: 1 })} GB`;
}

function formatUptime(sec) {
  if (typeof sec !== 'number' || !Number.isFinite(sec)) return '—';
  const days = Math.floor(sec / 86400);
  const hours = Math.floor((sec % 86400) / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  if (lang() === 'tr') return days > 0 ? `${days}g ${hours}sa` : hours > 0 ? `${hours}sa ${mins}dk` : `${mins}dk`;
  return days > 0 ? `${days}d ${hours}h` : hours > 0 ? `${hours}h ${mins}m` : `${mins}m`;
}

function formatRemainingMinutes(min) {
  const d = t();
  if (typeof min !== 'number' || !Number.isFinite(min)) return '—';
  if (min <= 0) return d.remZero;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h > 0 ? d.remHoursMins(h, m) : d.remMins(m);
}

function loadSeenBreaking() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.seenBreaking);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    const now = Date.now();
    const cleaned = {};
    for (const [id, seenAt] of Object.entries(parsed || {})) {
      if (typeof seenAt === 'number' && now - seenAt < SEEN_TTL_MS) cleaned[id] = seenAt;
    }
    return cleaned;
  } catch { return {}; }
}
function markBreakingSeen(id) {
  try {
    const seen = loadSeenBreaking();
    seen[id] = Date.now();
    localStorage.setItem(STORAGE_KEYS.seenBreaking, JSON.stringify(seen));
  } catch {}
}
function isBreakingSeen(id) { return Boolean(loadSeenBreaking()[id]); }

/* ── Language & Location DOM Sync ── */
function applyLanguageToDom() {
  const d = t();
  const v = v4();
  document.documentElement.lang = lang();
  fmt = getFormatters();

  for (const node of document.querySelectorAll('[data-i18n]')) {
    const val = d[node.dataset.i18n];
    if (typeof val === 'string') node.textContent = val;
  }
  const loc = getActiveHomeLocation(prefs);
  if (el.homeLocationName) el.homeLocationName.textContent = loc.name || 'Nottingham';
  if (el.weatherSheetSub) el.weatherSheetSub.textContent = loc.name || 'Nottingham';
  if (el.homeLitQuote) el.homeLitQuote.hidden = prefs.homeScreen.showFacts === false;
  if (el.homeQuekiShortcut) el.homeQuekiShortcut.hidden = prefs.homeScreen.showTasksShortcut === false;

  if (el.notifCentreTitle) el.notifCentreTitle.textContent = v.notifTitle;
  if (el.notifPrefsBtn) el.notifPrefsBtn.textContent = v.notifPrefsBtn;
  if (el.notifFilterAll) el.notifFilterAll.textContent = v.notifAll;
  if (el.notifFilterUnread) el.notifFilterUnread.textContent = v.notifUnread;
  if (el.notifMarkAll) el.notifMarkAll.textContent = v.notifMarkAllRead;
  if (el.notifClearAll) el.notifClearAll.textContent = v.notifClear;
  if (el.settingsSearch) el.settingsSearch.placeholder = v.settingsSearchPlaceholder;
  if (el.widgetEditorTitle) el.widgetEditorTitle.textContent = v.widgetEditorTitle;
  if (el.widgetEditorSub) el.widgetEditorSub.textContent = v.widgetEditorSub;
  if (el.weOrientLand) el.weOrientLand.textContent = v.widgetLandscape;
  if (el.weOrientPort) el.weOrientPort.textContent = v.widgetPortrait;
  if (el.weRestoreBtn) el.weRestoreBtn.textContent = v.widgetRestoreDefault;
  if (el.marketsWatchlistBtn) el.marketsWatchlistBtn.textContent = v.watchlist;
  if (el.moreBriefingBtn) el.moreBriefingBtn.textContent = v.briefingBtn;
  if (el.briefingDismiss) el.briefingDismiss.textContent = v.briefingDismiss;
  if (el.widgetEditorClose) el.widgetEditorClose.textContent = d.settingsClose;
  if (el.settingsBackBtnLabel) el.settingsBackBtnLabel.textContent = v.settingsBack;
  if (el.litSaverHint) el.litSaverHint.textContent = v.litScreensaverHint;
  if (el.indoorStaleDot) el.indoorStaleDot.title = v.indoorStatusStale;
  if (el.sleepCurtain) el.sleepCurtain.setAttribute('aria-label', v.sleepCurtainAria);
  if (el.homeLitQuote) el.homeLitQuote.setAttribute('aria-label', v.ariaOpenLitQuote);
  if (el.homeScenePrev) el.homeScenePrev.setAttribute('aria-label', d.artPrevAria || 'Previous artwork');
  if (el.homeSceneNext) el.homeSceneNext.setAttribute('aria-label', d.artNextAria || 'Next artwork');
  if (el.homeLocationChip) el.homeLocationChip.setAttribute('aria-label', v.ariaLocationSettings);
  if (el.notifBellBtn) { el.notifBellBtn.setAttribute('aria-label', v.ariaNotifBell); el.notifBellBtn.title = v.ariaNotifBell; }
  if (el.settingsToggle) { el.settingsToggle.setAttribute('aria-label', v.ariaSettingsBtn); el.settingsToggle.title = v.ariaSettingsBtn; }
  for (const b of el.feedNotifBtns) b.setAttribute('aria-label', v.ariaNotifBell);
  for (const b of el.feedSettingsBtns) b.setAttribute('aria-label', v.ariaSettingsBtn);
  if (el.breakingDismiss) el.breakingDismiss.setAttribute('aria-label', v.ariaDismiss);
  if (el.notifBannerDismiss) el.notifBannerDismiss.setAttribute('aria-label', v.ariaDismiss);
  syncNewsControlsUi();
  syncDndUi();
  for (const b of el.marketsRangeBtns) {
    const rKey = b.dataset.marketRange;
    if (v.rangeLabels?.[rKey]) b.textContent = v.rangeLabels[rKey];
    b.classList.toggle('is-active', rKey === prefs.markets.range);
  }

  updateWorldDate();
  positionTabIndicator(false);
}

function getNewsSection() {
  const sec = prefs.news?.section;
  return sec === 'world' || sec === 'tech' ? sec : 'all';
}

function syncNewsControlsUi() {
  const v = v4();
  const section = getNewsSection();
  const activeMode = section === 'tech' ? (prefs.techAi.viewMode || 'for_you') : (prefs.worldNews.viewMode || 'for_you');
  for (const b of el.newsSectionBtns) {
    const s = b.dataset.newsSection;
    b.textContent = s === 'all' ? v.newsSectionAll : s === 'world' ? v.newsSectionWorld : v.newsSectionTech;
    b.classList.toggle('is-active', s === section);
  }
  for (const b of el.newsModeBtns) {
    const m = b.dataset.newsMode;
    b.textContent = m === 'for_you' ? v.forYou : m === 'latest' ? v.latest : v.following;
    b.classList.toggle('is-active', activeMode === m);
  }
  if (el.newsModeFollowing) el.newsModeFollowing.hidden = section === 'tech';
  if (el.newsFilterAi) {
    el.newsFilterAi.hidden = section === 'world';
    el.newsFilterAi.classList.toggle('is-active', Boolean(prefs.techAi.aiOnly));
  }
  if (el.newsPrefsBtn) el.newsPrefsBtn.textContent = section === 'tech' ? v.topics : v.personalise;
  el.viewNews?.classList.toggle('is-tech-section', section === 'tech');
}

function syncDndUi() {
  const v = v4();
  const manual = Boolean(prefs.dnd?.manualActive);
  const scheduled = !manual && isInQuietHours(new Date(), prefs.dnd, tz());
  const active = isDndActive(new Date(), prefs.dnd, tz());
  document.body.classList.toggle('is-dnd-active', active);
  const titleText = manual
    ? v.dndToggleOn
    : scheduled
      ? `${v.dndScheduledHint} (${v.dndToggleOff})`
      : v.dndToggleOff;
  for (const btn of el.dndToggleBtns) {
    btn.classList.toggle('is-dnd-on', manual);
    btn.classList.toggle('is-dnd-scheduled', scheduled);
    btn.setAttribute('aria-pressed', manual ? 'true' : 'false');
    btn.setAttribute('aria-label', titleText);
    btn.title = titleText;
  }
}

function toggleManualDnd() {
  prefs.dnd = { ...(prefs.dnd || {}), manualActive: !Boolean(prefs.dnd?.manualActive) };
  persistPrefs();
  syncDndUi();
  if (prefs.dnd.manualActive) {
    hideNotifBanner();
    hideBreakingBand();
  }
  if (state.openSheet === 'settings' && state.settingsCat === 'notifications') renderSettingsApp();
}

function updateWorldDate() {
  const raw = fmt.date.format(new Date());
  const text = raw.charAt(0).toLocaleUpperCase(fmt.loc) + raw.slice(1);
  if (el.newsDate) el.newsDate.textContent = text;
}

function syncTopbarAlertClass() {
  const hasIsland = Boolean(el.islandCapsule && !el.islandCapsule.hidden);
  const hasConn = Boolean(el.connectionAlertPill && !el.connectionAlertPill.hidden);
  const hasMoon = Boolean(el.sleepMoonChip && !el.sleepMoonChip.hidden);
  document.body.classList.toggle('has-topbar-alert', hasIsland || hasConn || hasMoon);
}

function switchLanguage() {
  prefs.general.lang = lang() === 'en' ? 'tr' : 'en';
  persistPrefs();
  applyLanguageToDom();
  evaluateSleepMode(new Date());
  updateClock();
  updateFullscreenUi();
  renderLiveActivity();
  if (state.lastWeatherPayload) renderWeather(state.lastWeatherPayload, false);
  if (state.worldPayload || state.techPayload) renderUnifiedNews(false);
  if (state.marketsPayload) renderMarkets(state.marketsPayload, false);
  if (state.nottPayload) renderNottingham(state.nottPayload, false);
  if (state.liveWorldPayload) drawLiveWorld();
  if (state.homePayload) renderStatusCards(el.homeList, state.homePayload.devices || []);
  if (state.systemPayload) renderSystem(state.systemPayload, false);
  if (state.openSheet === 'notif') renderNotificationCentre();
  if (state.openSheet === 'settings') renderSettingsApp();
  if (state.openSheet === 'widgets') renderWidgetEditor();
  if (state.activeTab === 'literary') renderLiteraryClock({ animate: false });
  renderHomeLiteraryQuote({ animate: false });
  renderIndoorWeatherPanel();
  renderLiteraryEnvBar();
  renderExtraWidgets();
  state.discoverPayload = null;
  state.lastFetched.discover = 0;
  state.lastFetched.world = 0;
  state.lastFetched.tech = 0;
  if (state.activeTab === 'news') void pollAllNews(false);
  else if (state.activeTab === 'more' && state.activeApp === 'discover') void pollDiscover(false);
}

/* ── Ambient Mode & Sleep Schedule ── */
function exitAmbient() {
  state.lastInteractionMs = Date.now();
  if (state.isAmbient) {
    state.isAmbient = false;
    document.body.classList.remove('is-ambient');
  }
}

function evaluateAmbient() {
  const want = shouldEnterAmbient({
    enabled: prefs.displaySleep.ambientEnabled !== false,
    activeTab: state.activeTab,
    hasOpenSheet: Boolean(state.openSheet) || state.islandExpanded || (el.sleepPopover && !el.sleepPopover.hidden),
    hasBreaking: state.breakingActive,
    isSleeping: state.isSleeping,
    idleMs: Date.now() - state.lastInteractionMs,
    timeoutMs: AMBIENT_TIMEOUT_MS,
  });
  if (want !== state.isAmbient) {
    state.isAmbient = want;
    document.body.classList.toggle('is-ambient', want);
  }
}

function closeSleepPopover() {
  if (el.sleepPopover) el.sleepPopover.hidden = true;
  if (el.sleepMoonChip) el.sleepMoonChip.setAttribute('aria-expanded', 'false');
}

function evaluateSleepMode(now = new Date()) {
  const d = t();
  const zone = tz();
  const slpEnabled = prefs.displaySleep.sleepScheduleEnabled !== false;
  const inWindow = isInSleepWindow(now, zone, prefs.displaySleep.sleepStartHour ?? 22, prefs.displaySleep.sleepEndHour ?? 7);
  if (state.stayAwakeUntilMs > 0 && now.getTime() >= state.stayAwakeUntilMs) {
    state.stayAwakeUntilMs = 0;
    saveStayAwakeUntil(0);
  }
  const stayingAwake = state.stayAwakeUntilMs > now.getTime();
  const stayAwakeForLiterary = state.activeTab === 'literary' && Boolean(prefs.literaryClock?.alwaysOn);
  const wantSleep = !stayAwakeForLiterary && shouldSleepNow({
    now,
    scheduleEnabled: slpEnabled,
    peekUntilMs: state.sleepPeekUntilMs,
    stayAwakeUntilMs: state.stayAwakeUntilMs,
    timezone: zone,
    startHour: prefs.displaySleep.sleepStartHour ?? 22,
    endHour: prefs.displaySleep.sleepEndHour ?? 7,
  });

  const showMoon = slpEnabled && inWindow && !wantSleep;
  if (el.sleepMoonChip) {
    el.sleepMoonChip.hidden = !showMoon;
    el.sleepMoonChip.classList.toggle('is-staying-awake', stayingAwake);
    el.sleepMoonChip.title = stayingAwake ? d.sleepStayingAwake(formatApiClock(new Date(state.stayAwakeUntilMs).toISOString())) : d.sleepMoonTitle;
  }
  syncTopbarAlertClass();
  if (el.sleepStayAwakeBtn && el.sleepPopoverStatus) {
    if (stayingAwake) {
      const msg = d.sleepStayingAwake(formatApiClock(new Date(state.stayAwakeUntilMs).toISOString()));
      el.sleepStayAwakeBtn.textContent = d.sleepResumeSchedule;
      el.sleepPopoverStatus.textContent = msg;
    } else {
      el.sleepStayAwakeBtn.textContent = d.sleepStayAwakeBtn;
      el.sleepPopoverStatus.textContent = d.sleepMoonTitle;
    }
  }

  if (wantSleep) {
    closeSleepPopover();
    closeAllSheets();
    if (!state.isSleeping) {
      state.isSleeping = true;
      state.isAmbient = false;
      document.body.classList.remove('is-ambient');
      document.body.classList.add('is-sleeping', 'is-paused');
      if (el.sleepCurtain) el.sleepCurtain.hidden = false;
      void releaseWakeLock();
    }
    if (el.sleepCurtainClock) el.sleepCurtainClock.textContent = fmt.hm.format(now);
    if (el.sleepCurtainHint) el.sleepCurtainHint.textContent = d.sleepWakeHint;
    return;
  }

  if (state.isSleeping) {
    state.isSleeping = false;
    document.body.classList.remove('is-sleeping');
    document.body.classList.toggle('is-paused', document.hidden);
    if (el.sleepCurtain) el.sleepCurtain.hidden = true;
    if (isFullscreenActive() || state.keepAwake) void requestWakeLock();
    void pollWeather();
    void pollBreaking();
    void syncNotificationsAndActivities();
  }
}

function toggleStayAwakeTonight(event) {
  if (event) event.stopPropagation();
  const now = new Date();
  if (state.stayAwakeUntilMs > now.getTime()) {
    state.stayAwakeUntilMs = 0;
    saveStayAwakeUntil(0);
    state.sleepPeekUntilMs = now.getTime() + getWakeDurationMs(prefs.displaySleep.wakeDurationMin);
  } else {
    state.stayAwakeUntilMs = computeStayAwakeUntilMs(now, tz(), prefs.displaySleep.sleepStartHour ?? 22, prefs.displaySleep.sleepEndHour ?? 7);
    saveStayAwakeUntil(state.stayAwakeUntilMs);
  }
  closeSleepPopover();
  evaluateSleepMode(now);
}

function wakeFromSleep(event) {
  if (event) event.stopPropagation();
  state.sleepPeekUntilMs = Date.now() + getWakeDurationMs(prefs.displaySleep.wakeDurationMin);
  state.lastInteractionMs = Date.now();
  evaluateSleepMode(new Date());
  updateClock();
  void pollWeather();
  void pollBreaking();
}

function sleepImmediately(event) {
  if (event) event.stopPropagation();
  state.sleepPeekUntilMs = 0;
  state.stayAwakeUntilMs = 0;
  saveStayAwakeUntil(0);
  closeSleepPopover();
  evaluateSleepMode(new Date());
}

function recordInteraction(event) {
  if (state.isSleeping) return;
  state.lastInteractionMs = Date.now();
  if (
    prefs.displaySleep.sleepScheduleEnabled !== false &&
    isInSleepWindow(new Date(), tz(), prefs.displaySleep.sleepStartHour ?? 22, prefs.displaySleep.sleepEndHour ?? 7) &&
    state.stayAwakeUntilMs <= Date.now() &&
    !(event?.target?.closest?.('#sleep-now-btn'))
  ) {
    state.sleepPeekUntilMs = Date.now() + getWakeDurationMs(prefs.displaySleep.wakeDurationMin);
  }
}

function isFuturisticArtActive() {
  const eff = document.body.dataset.appearance;
  return (eff === 'soft' || eff === 'night') && prefs.homeScreen?.visualStyle !== 'nature';
}

function getActiveArtPool() {
  return document.body.dataset.appearance === 'night' ? FUTURISTIC_SCENES_DARK : FUTURISTIC_SCENES_LIGHT;
}

/* ── Appearance, Night Mode, Clock & Fullscreen ── */
function applyAppearance() {
  prefs.appearance.mode = normalizeAppearance(prefs.appearance.mode);
  const isNight = document.body.classList.contains('night-mode');
  const effective = resolveEffectiveAppearance({
    appearance: prefs.appearance.mode,
    activeTab: state.activeTab,
    activeApp: state.activeApp,
    isNight,
  });
  document.body.dataset.appearanceMode = prefs.appearance.mode;
  document.body.dataset.appearance = effective;
  const futuristic = isFuturisticArtActive();
  document.body.classList.toggle('is-futuristic-art', futuristic);
  if (futuristic) {
    const poolKey = effective === 'night' ? 'dark' : 'light';
    if (state.lastArtPool !== poolKey) {
      state.lastArtPool = poolKey;
      void applyCardArtwork(0);
    }
  } else if (state.lastArtPool !== 'nature') {
    state.lastArtPool = 'nature';
    if (state.scenes.length > 0 && state.sceneIndex >= 0) {
      const cur = state.scenes[state.sceneIndex];
      if (cur?.proxyUrl) void crossfadeCardLayer(cur.proxyUrl, cur.source || '');
    }
  }
  for (const btn of el.appearanceBtns) {
    const active = btn.dataset.appearance === prefs.appearance.mode;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-checked', active ? 'true' : 'false');
  }
  el.themeColorMeta?.setAttribute('content', themeColorForAppearance(effective, isNight));
  if (state.activeTab === 'literary') applyLiteraryThemeAndChrome();
  requestAnimationFrame(() => positionTabIndicator(false));
}

function applyNightMode() {
  const mode = prefs.appearance.nightMode || 'auto';
  let shouldBeNight = false;
  if (mode === 'night') shouldBeNight = true;
  else if (mode === 'day') shouldBeNight = false;
  else if (state.lastIsDay !== null) shouldBeNight = !state.lastIsDay;
  else {
    const hr = Number(new Intl.DateTimeFormat('en-GB', { timeZone: tz(), hour: '2-digit', hour12: false }).format(new Date()));
    shouldBeNight = hr < 7 || hr >= 21;
  }
  document.body.classList.toggle('night-mode', shouldBeNight);
  applyAppearance();
}

function updateClock() {
  if (document.hidden) return;
  const now = new Date();
  evaluateSleepMode(now);
  evaluateAmbient();
  syncDndUi();
  if (state.isSleeping) return;
  el.clockHm.textContent = fmt.hm.format(now);
  const rawDate = fmt.date.format(now);
  el.clockDate.textContent = rawDate.charAt(0).toLocaleUpperCase(fmt.loc) + rawDate.slice(1);
  applyNightMode();

  // Keep Home literary quotation synchronized to the exact minute with a gentle 1.5s crossfade
  const parts = formatLocalTimeParts(now, tz());
  if (el.dialHourHand && el.dialMinHand) {
    const hAngle = ((parts.hour % 12) + parts.minute / 60) * 30;
    const mAngle = parts.minute * 6;
    el.dialHourHand.setAttribute('transform', `rotate(${hAngle.toFixed(1)} 50 50)`);
    el.dialMinHand.setAttribute('transform', `rotate(${mAngle.toFixed(1)} 50 50)`);
  }
  if (state.litDb && parts.timeKey !== state.homeLitMinuteKey) {
    renderHomeLiteraryQuote({ animate: state.homeLitMinuteKey !== null });
  }

  // Check if Morning / Evening briefing is due
  if (!state.openSheet && !state.islandExpanded && state.activeTab === 'home' && state.lastWeatherPayload) {
    const due = detectDueBriefing(now, prefs, tz());
    if (due && state.activeBriefingKey !== due.key) {
      openBriefing(due.period, due.key);
    }
  }

  // Check if optional Literary Clock idle screensaver should activate (disabled by default)
  const lc = prefs.literaryClock || {};
  if (shouldActivateScreensaver({
    enabled: Boolean(lc.screensaverEnabled),
    timeoutMin: lc.screensaverTimeoutMin ?? 5,
    idleMs: Date.now() - state.lastInteractionMs,
    activeTab: state.activeTab,
    hasOpenSheet: Boolean(state.openSheet) || state.islandExpanded || (el.sleepPopover && !el.sleepPopover.hidden),
    isSleeping: state.isSleeping,
    isMediaPlaying: false,
    hasBreaking: state.breakingActive,
  })) {
    enterLiteraryScreensaver();
  }
}

function isFullscreenActive() { return Boolean(document.fullscreenElement || document.webkitFullscreenElement); }

async function releaseWakeLock() {
  const lock = state.wakeLock;
  state.wakeLock = null;
  if (lock && !lock.released && typeof lock.release === 'function') {
    try { await lock.release(); } catch {}
  }
}

function updateFullscreenUi() { syncViewportHeight(); }

async function requestWakeLock() {
  if (!('wakeLock' in navigator)) return false;
  if (state.wakeLock && !state.wakeLock.released) return true;
  try {
    const lock = await navigator.wakeLock.request('screen');
    state.wakeLock = lock;
    lock.addEventListener('release', () => { if (state.wakeLock === lock) state.wakeLock = null; });
    return true;
  } catch { return false; }
}

async function enterFullscreenAndWakeLock() {
  state.keepAwake = true;
  const docEl = document.documentElement;
  if (!isFullscreenActive()) {
    const req = docEl.requestFullscreen || docEl.webkitRequestFullscreen;
    if (typeof req === 'function') {
      await Promise.resolve().then(() => req.call(docEl, { navigationUI: 'hide' })).catch(() => req.call(docEl)).catch(() => null);
    }
  }
  await requestWakeLock();
}

async function toggleFullscreen() {
  if (isFullscreenActive()) {
    const exit = document.exitFullscreen || document.webkitExitFullscreen;
    if (typeof exit === 'function') await Promise.resolve().then(() => exit.call(document)).catch(() => null);
  } else {
    await enterFullscreenAndWakeLock();
  }
}

/* ── V4 Live Activity — Bambu Lab A1 Dynamic Island ── */
const CHECK_SVG = '<svg class="ui-svg ui-svg-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5 9.5 17 19 7.5"/></svg>';
const PRINTER_SVG = '<svg class="ui-svg ui-svg-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h16M6 20V8l6-4 6 4v12"/><path d="M9 14h6M12 9v5"/></svg>';

function renderLiveActivity() {
  const b = state.activities?.bambu || null;
  const enabled = prefs.liveActivities.bambuEnabled !== false;
  if (!el.islandCapsule) return;

  if (!enabled || !b || !b.active) {
    el.islandCapsule.hidden = true;
    el.islandExpanded.hidden = true;
    state.islandExpanded = false;
    syncTopbarAlertClass();
    return;
  }

  const v = v4();
  const isCompleted = b.phase === 'completed';
  const isPaused = b.phase === 'paused';
  const isFailed = b.phase === 'failed';
  const pct = typeof b.progressPercent === 'number' ? Math.max(0, Math.min(100, Math.round(b.progressPercent))) : 0;

  el.islandCapsule.hidden = false;
  el.islandCapsule.classList.toggle('is-completed', isCompleted);
  el.islandCapsule.classList.toggle('is-paused', isPaused);
  el.islandCapsule.classList.toggle('is-failed', isFailed);

  el.islandIcon.innerHTML = isCompleted ? CHECK_SVG : PRINTER_SVG;
  el.islandRingSvg.style.display = isCompleted ? 'none' : 'block';
  el.islandRingFg.style.strokeDashoffset = String(RING_CIRCUMFERENCE * (1 - pct / 100));

  if (isCompleted) {
    el.islandPrimary.textContent = v.bambuActiveCompleted;
    el.islandSecondary.textContent = b.jobName || '';
  } else {
    el.islandPrimary.textContent = typeof b.progressPercent === 'number' ? `${pct}%` : (v.bambuPhaseLabels[b.phase] || b.phase);
    el.islandSecondary.textContent = typeof b.remainingMinutes === 'number' && b.remainingMinutes > 0
      ? v.bambuActiveRemaining(b.remainingMinutes)
      : (v.bambuPhaseLabels[b.phase] || '');
  }

  if (state.islandExpanded) renderExpandedIsland(b);
  syncTopbarAlertClass();
}

function renderExpandedIsland(b) {
  const d = t();
  const v = v4();
  const isCompleted = b.phase === 'completed';
  const pct = typeof b.progressPercent === 'number' ? Math.max(0, Math.min(100, Math.round(b.progressPercent))) : 0;
  const phaseLabel = v.bambuPhaseLabels[b.phase] || b.phase;
  const etaStr = b.etaIso ? formatApiClock(b.etaIso) : '—';
  const layerStr = b.layer !== null || b.totalLayers !== null ? `${b.layer ?? '—'} / ${b.totalLayers ?? '—'}` : '—';
  const filamentHtml = b.filament?.type
    ? `${b.filament.color ? `<span class="filament-swatch" style="background:${b.filament.color}"></span>` : ''}${b.filament.type}`
    : '—';

  el.islandExpandedContent.innerHTML = `
    <div class="island-exp-head">
      <div>
        <h3 class="island-exp-title">${b.printerName || 'Bambu Lab A1'}</h3>
        <div class="island-exp-sub">${b.jobName ? `${b.jobName} • ` : ''}${phaseLabel}</div>
      </div>
      <div class="island-exp-pct">${isCompleted ? '100%' : (typeof b.progressPercent === 'number' ? `${pct}%` : '—')}</div>
    </div>
    <div class="island-exp-bar"><div class="island-exp-fill${isCompleted ? ' is-completed' : ''}" style="width:${isCompleted ? 100 : pct}%"></div></div>
    <div class="island-exp-grid">
      <div class="island-exp-cell"><div class="island-exp-cell-lbl">${d.bambuRemaining}</div><div class="island-exp-cell-val">${formatRemainingMinutes(b.remainingMinutes)}</div></div>
      <div class="island-exp-cell"><div class="island-exp-cell-lbl">${v.bambuActiveEta}</div><div class="island-exp-cell-val">${etaStr}</div></div>
      <div class="island-exp-cell"><div class="island-exp-cell-lbl">${d.bambuNozzle}</div><div class="island-exp-cell-val">${b.nozzleTemp !== null ? `${formatNumber(b.nozzleTemp, 1)}°C${b.nozzleTargetTemp ? ` / ${Math.round(b.nozzleTargetTemp)}°` : ''}` : '—'}</div></div>
      <div class="island-exp-cell"><div class="island-exp-cell-lbl">${d.bambuBed}</div><div class="island-exp-cell-val">${b.bedTemp !== null ? `${formatNumber(b.bedTemp, 1)}°C${b.bedTargetTemp ? ` / ${Math.round(b.bedTargetTemp)}°` : ''}` : '—'}</div></div>
      <div class="island-exp-cell"><div class="island-exp-cell-lbl">${v.bambuActiveLayer}</div><div class="island-exp-cell-val">${layerStr}</div></div>
      <div class="island-exp-cell"><div class="island-exp-cell-lbl">${v.bambuActiveFilament}</div><div class="island-exp-cell-val">${filamentHtml}</div></div>
    </div>
    <div class="island-exp-foot"><span>${v.bambuActiveReadOnly}</span><span>${b.observedAt ? formatApiClock(b.observedAt) : '—'}</span></div>
  `;
}

/* ── V4 Notification Centre, Badge & iOS Banners ── */
function notifIconSvg(category, severity) {
  if (severity === 'success') return CHECK_SVG;
  if (category === 'printer') return PRINTER_SVG;
  if (category === 'weather') return '<svg class="ui-svg ui-svg-xs" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M7 18h10a4 4 0 0 0 .8-7.9A5.5 5.5 0 0 0 7.2 10 3.5 3.5 0 0 0 7 18Z"/></svg>';
  if (category === 'sensor') return '<svg class="ui-svg ui-svg-xs" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 2.5C12 2.5 5 10 5 14.5a7 7 0 0 0 14 0C19 10 12 2.5 12 2.5Z"/></svg>';
  if (category === 'news') return '<svg class="ui-svg ui-svg-xs" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M3 12h18"/></svg>';
  return '<svg class="ui-svg ui-svg-xs" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 8v4M12 16h.01"/></svg>';
}

function updateUnreadBadge(count, animatePop = false) {
  state.unreadCount = Math.max(0, Number(count) || 0);
  const targets = [el.notifBadge, ...el.notifBadgesAll].filter(Boolean);
  for (const badge of targets) {
    if (state.unreadCount === 0) {
      badge.hidden = true;
      continue;
    }
    badge.hidden = false;
    badge.textContent = state.unreadCount > 99 ? '99+' : String(state.unreadCount);
    if (animatePop) {
      badge.classList.remove('is-pop');
      void badge.offsetWidth;
      badge.classList.add('is-pop');
    }
  }
}

function hideNotifBanner() {
  clearTimeout(state.bannerTimer);
  state.bannerTimer = null;
  if (!el.notifBanner || el.notifBanner.hidden) { state.bannerActive = false; return; }
  el.notifBanner.classList.add('is-leaving');
  setTimeout(() => {
    el.notifBanner.hidden = true;
    el.notifBanner.classList.remove('is-leaving');
    state.bannerActive = false;
    if (state.bannerQueue.length > 0) setTimeout(showNextBanner, 250);
  }, 280);
}

function showNextBanner() {
  if (state.bannerActive || state.bannerQueue.length === 0) return;
  const item = state.bannerQueue.shift();
  if (!shouldShowBanner(item, prefs.dnd, new Date(), tz(), prefs.notifications.bannersEnabled !== false)) {
    if (state.bannerQueue.length > 0) showNextBanner();
    return;
  }
  state.bannerActive = true;
  el.notifBanner.className = `notif-banner sev-${item.severity || 'info'}`;
  el.notifBannerIcon.innerHTML = notifIconSvg(item.category, item.severity);
  el.notifBannerTitle.textContent = lang() === 'tr' ? (item.titleTr || item.titleEn) : item.titleEn;
  el.notifBannerBody.textContent = lang() === 'tr' ? (item.bodyTr || item.bodyEn) : item.bodyEn;
  el.notifBannerTime.textContent = formatRelativeTime(item.createdAt);
  el.notifBanner.hidden = false;
  el.notifBanner.onclick = (e) => {
    if (e.target.closest('#notif-banner-dismiss')) return;
    hideNotifBanner();
    handleNotificationAction(item.action);
    void markNotificationRead(item.id);
  };
  const dur = Math.max(4, Math.min(20, Number(prefs.notifications.bannerDurationSec || 8))) * 1000;
  clearTimeout(state.bannerTimer);
  state.bannerTimer = setTimeout(hideNotifBanner, dur);
}

function handleNotificationAction(action) {
  if (!action) { openSheet('notif'); return; }
  if (action.type === 'open_tab' && action.tab) setActiveTab(action.tab, { animate: true });
  else if (action.type === 'open_app' && action.app) { setActiveTab('more'); showSubApp(action.app, { animate: true }); }
  else if (action.type === 'open_sheet' && action.sheet) openSheet(action.sheet);
  else if (action.type === 'open_activity') {
    if (state.activities?.bambu?.active) {
      state.islandExpanded = true;
      el.islandExpanded.hidden = false;
      renderExpandedIsland(state.activities.bambu);
    }
  } else if (action.type === 'open_url') {
    const safe = safeExternalUrl(action.url);
    if (safe) window.open(safe, '_blank', 'noopener,noreferrer');
  }
}

function groupNotifications(list) {
  const now = new Date();
  const todayStr = now.toISOString().slice(0, 10);
  const yestStr = new Date(now.getTime() - 86_400_000).toISOString().slice(0, 10);
  const v = v4();
  const groups = { [v.notifToday]: [], [v.notifYesterday]: [], [v.notifEarlier]: [] };
  for (const it of list) {
    const dStr = typeof it.createdAt === 'string' ? it.createdAt.slice(0, 10) : '';
    if (dStr === todayStr) groups[v.notifToday].push(it);
    else if (dStr === yestStr) groups[v.notifYesterday].push(it);
    else groups[v.notifEarlier].push(it);
  }
  return Object.entries(groups).filter(([, arr]) => arr.length > 0);
}

function renderNotificationCentre() {
  const v = v4();
  el.notifFilterAll?.classList.toggle('is-active', state.notifFilter === 'all');
  el.notifFilterUnread?.classList.toggle('is-active', state.notifFilter === 'unread');
  el.notifList.replaceChildren();

  const filtered = state.notifFilter === 'unread'
    ? state.notifications.filter((n) => !n.read)
    : state.notifications;

  if (filtered.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'notif-empty';
    empty.innerHTML = `<svg class="ui-svg" style="width:40px;height:40px;opacity:0.4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg><h3>${v.notifEmptyTitle}</h3><p>${v.notifEmptyBody}</p>`;
    el.notifList.appendChild(empty);
    return;
  }

  for (const [groupName, items] of groupNotifications(filtered)) {
    const h = document.createElement('div');
    h.className = 'notif-group-title';
    h.textContent = groupName;
    el.notifList.appendChild(h);

    for (const item of items) {
      const card = document.createElement('article');
      card.className = `notif-item${item.read ? '' : ' is-unread'}`;
      const ico = document.createElement('span');
      ico.className = `notif-sev-icon sev-${item.severity || 'info'}`;
      ico.innerHTML = notifIconSvg(item.category, item.severity);
      const body = document.createElement('div');
      body.className = 'notif-item-body';
      const head = document.createElement('div');
      head.className = 'notif-item-head';
      const title = document.createElement('span');
      title.className = 'notif-item-title';
      title.textContent = lang() === 'tr' ? (item.titleTr || item.titleEn) : item.titleEn;
      const time = document.createElement('span');
      time.className = 'notif-item-time';
      time.textContent = formatRelativeTime(item.createdAt);
      head.append(title, time);
      const text = document.createElement('p');
      text.className = 'notif-item-text';
      text.textContent = lang() === 'tr' ? (item.bodyTr || item.bodyEn) : item.bodyEn;
      body.append(head, text);

      const acts = document.createElement('div');
      acts.className = 'notif-item-actions';
      if (item.action) {
        const openBtn = document.createElement('button');
        openBtn.type = 'button';
        openBtn.className = 'notif-ghost-btn';
        openBtn.textContent = v.notifOpen;
        openBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          closeAllSheets();
          handleNotificationAction(item.action);
          void markNotificationRead(item.id);
        });
        acts.appendChild(openBtn);
      }
      const disBtn = document.createElement('button');
      disBtn.type = 'button';
      disBtn.className = 'notif-ghost-btn';
      disBtn.textContent = v.notifDismiss;
      disBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        void dismissNotification(item.id);
      });
      acts.appendChild(disBtn);
      body.appendChild(acts);
      card.append(ico, body);
      card.addEventListener('click', () => { if (!item.read) void markNotificationRead(item.id); });
      el.notifList.appendChild(card);
    }
  }
}

async function syncNotificationsAndActivities() {
  try {
    const [nRes, aRes] = await Promise.all([
      fetch(`/api/notifications?deviceId=${encodeURIComponent(deviceId)}`, { cache: 'no-store' }),
      fetch('/api/activities', { cache: 'no-store' }),
    ]);
    if (nRes.ok) {
      state.serverUnreachable = false;
      const nData = await nRes.json();
      state.notifications = Array.isArray(nData.items) ? nData.items : [];
      updateUnreadBadge(nData.unreadCount || 0, false);
      if (state.openSheet === 'notif') renderNotificationCentre();
    }
    if (aRes.ok) {
      state.activities = await aRes.json();
      renderLiveActivity();
    }
  } catch {
    state.serverUnreachable = true;
    updateConnectionAlert(true, v4().serverOfflineBanner);
  }
}

async function markNotificationRead(id) {
  try {
    const res = await fetch(`/api/notifications/${encodeURIComponent(id)}/read`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deviceId }),
    });
    if (res.ok) {
      const data = await res.json();
      const target = state.notifications.find((n) => n.id === id);
      if (target) target.read = true;
      updateUnreadBadge(data.unreadCount, false);
      if (state.openSheet === 'notif') renderNotificationCentre();
    }
  } catch {}
}

async function dismissNotification(id) {
  try {
    const res = await fetch(`/api/notifications/${encodeURIComponent(id)}/dismiss`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deviceId }),
    });
    if (res.ok) {
      const data = await res.json();
      state.notifications = state.notifications.filter((n) => n.id !== id);
      updateUnreadBadge(data.unreadCount, false);
      if (state.openSheet === 'notif') renderNotificationCentre();
    }
  } catch {}
}

async function markAllNotificationsRead() {
  try {
    const res = await fetch('/api/notifications/read-all', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deviceId }),
    });
    if (res.ok) {
      for (const n of state.notifications) n.read = true;
      updateUnreadBadge(0, false);
      if (state.openSheet === 'notif') renderNotificationCentre();
    }
  } catch {}
}

async function clearVisibleNotifications() {
  const ids = (state.notifFilter === 'unread' ? state.notifications.filter((n) => !n.read) : state.notifications).map((n) => n.id);
  try {
    const res = await fetch('/api/notifications/clear', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deviceId, ids }),
    });
    if (res.ok) {
      const data = await res.json();
      const idSet = new Set(ids);
      state.notifications = state.notifications.filter((n) => !idSet.has(n.id));
      updateUnreadBadge(data.unreadCount, false);
      if (state.openSheet === 'notif') renderNotificationCentre();
    }
  } catch {}
}

const CLIENT_APP_VERSION = document.querySelector('meta[name="nottingham-app-version"]')?.content || '';
const RELOAD_META_KEY = 'nottingham_last_reload_v1';
let pendingServerVersion = '';

function maybeAutoUpdateToVersion(serverVersion) {
  if (!serverVersion || !CLIENT_APP_VERSION || serverVersion === CLIENT_APP_VERSION) return;
  pendingServerVersion = serverVersion;
  let lastMeta = { version: '', at: 0 };
  try {
    lastMeta = JSON.parse(sessionStorage.getItem(RELOAD_META_KEY) || '{}') || lastMeta;
  } catch {}
  const activeTag = document.activeElement?.tagName || '';
  const isEditingInput = activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT';
  if (!shouldAutoReload({
    clientVersion: CLIENT_APP_VERSION,
    serverVersion,
    lastReloadVersion: lastMeta.version,
    lastReloadAtMs: lastMeta.at,
    nowMs: Date.now(),
    isEditingInput,
    lastInteractionMs: state.lastInteractionMs || 0,
  })) {
    return;
  }
  try {
    sessionStorage.setItem(RELOAD_META_KEY, JSON.stringify({ version: serverVersion, at: Date.now() }));
  } catch {}
  window.location.replace(buildCacheBustUrl(window.location.href, serverVersion));
}

async function checkAppVersion() {
  if (!CLIENT_APP_VERSION || !navigator.onLine) return;
  try {
    const res = await fetch('/api/version', { cache: 'no-store' });
    if (!res.ok) return;
    const data = await res.json();
    if (data?.version) maybeAutoUpdateToVersion(data.version);
  } catch {}
}

function connectEventStream() {
  if (typeof window.EventSource !== 'function') return;
  try {
    state.sseSource?.close?.();
    const es = new EventSource(`/api/events/stream?deviceId=${encodeURIComponent(deviceId)}`);
    state.sseSource = es;
    es.addEventListener('hello', (ev) => {
      state.sseConnected = true;
      state.serverUnreachable = false;
      try {
        const d = JSON.parse(ev.data);
        updateUnreadBadge(d.unreadCount || 0, false);
        if (d.appVersion) maybeAutoUpdateToVersion(d.appVersion);
      } catch {}
    });
    es.addEventListener('notification', (ev) => {
      try {
        const { item, unreadCount, catchup } = JSON.parse(ev.data);
        if (item && !state.notifications.some((n) => n.id === item.id)) {
          state.notifications.unshift(item);
        }
        updateUnreadBadge(unreadCount, !catchup);
        if (state.openSheet === 'notif') renderNotificationCentre();
        if (!catchup && item) {
          exitAmbient();
          state.bannerQueue.push(item);
          showNextBanner();
        }
      } catch {}
    });
    es.addEventListener('activity', (ev) => {
      try {
        state.activities = JSON.parse(ev.data);
        renderLiveActivity();
      } catch {}
    });
    es.addEventListener('unread', (ev) => {
      try {
        const { unreadCount } = JSON.parse(ev.data);
        updateUnreadBadge(unreadCount, false);
      } catch {}
    });
    es.onerror = () => {
      state.sseConnected = false;
    };
  } catch {
    state.sseConnected = false;
  }
}

async function fetchServerRules() {
  try {
    const res = await fetch('/api/preferences/rules', { cache: 'no-store' });
    if (res.ok) state.serverRules = await res.json();
  } catch {}
}

async function updateServerRules(partial) {
  try {
    const res = await fetch('/api/preferences/rules', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(partial),
    });
    if (res.ok) state.serverRules = await res.json();
  } catch {}
}

/* ── Sheets & Apple-Style Settings App ── */
function closeAllSheets() {
  state.openSheet = null;
  el.sheetBackdrop.hidden = true;
  el.settingsSheet.hidden = true;
  el.notifCentre.hidden = true;
  el.widgetEditorSheet.hidden = true;
  el.weatherSheet.hidden = true;
  el.aqiSheet.hidden = true;
  if (el.indoorSheet) el.indoorSheet.hidden = true;
  el.articleSheet.hidden = true;
  el.briefingCard.hidden = true;
  el.islandExpanded.hidden = true;
  state.islandExpanded = false;
  el.settingsToggle?.setAttribute('aria-expanded', 'false');
  el.notifBellBtn?.setAttribute('aria-expanded', 'false');
}

function openSheet(kind, opts = {}) {
  exitAmbient();
  closeSleepPopover();
  closeAllSheets();
  state.openSheet = kind;
  el.sheetBackdrop.hidden = false;

  if (kind === 'settings') {
    if (opts.category) state.settingsCat = opts.category;
    el.settingsLayout.classList.toggle('is-detail', Boolean(opts.category));
    renderSettingsApp();
    el.settingsSheet.hidden = false;
    el.settingsToggle?.setAttribute('aria-expanded', 'true');
  } else if (kind === 'notif') {
    renderNotificationCentre();
    el.notifCentre.hidden = false;
    el.notifBellBtn?.setAttribute('aria-expanded', 'true');
    void syncNotificationsAndActivities();
  } else if (kind === 'widgets') {
    renderWidgetEditor();
    el.widgetEditorSheet.hidden = false;
  } else if (kind === 'weather') {
    renderWeatherSheet();
    el.weatherSheet.hidden = false;
  } else if (kind === 'aqi') {
    renderAqiSheet();
    el.aqiSheet.hidden = false;
  } else if (kind === 'indoor') {
    renderIndoorSheet();
    if (el.indoorSheet) el.indoorSheet.hidden = false;
    void pollHomeDevices();
  } else if (kind === 'article') {
    el.articleSheet.hidden = false;
  } else if (kind === 'briefing') {
    el.briefingCard.hidden = false;
  }
}

function buildSysInfoRows() {
  const d = t();
  const payload = state.lastWeatherPayload;
  const w = payload?.data?.weather || null;
  const aqi = payload?.data?.airQuality || null;
  const wakeActive = Boolean(state.wakeLock && !state.wakeLock.released);
  return [
    [d.sysConnLabel, state.serverUnreachable ? d.offlineShort : (payload?.status === 'ok' ? d.live : d.stale), false],
    [d.sysUpdatedLabel, payload?.fetchedAt ? formatApiClock(payload.fetchedAt) : '—', false],
    [d.sysTimezoneLabel, tz(), false],
    [d.sysSourceLabel, payload?.source || 'Open-Meteo', false],
    [d.sysWeatherObsLabel, w?.observedAt ? formatApiClock(w.observedAt) : '—', false],
    [d.sysAqiObsLabel, aqi?.observedAt ? formatApiClock(aqi.observedAt) : '—', false],
    [d.sysBbcLabel, state.bbcStatusText || d.bbcWaiting, false],
    [d.sysWakeLockLabel, wakeActive ? d.wakeOn : !('wakeLock' in navigator) ? d.wakeUnsupported : d.wakeOff, false],
    [d.sysPhotoLabel, state.currentPhotoCredit || '—', true],
  ];
}

function renderSettingsApp() {
  renderSettingsNav(el.settingsNav, {
    activeCat: state.settingsCat,
    searchQuery: state.settingsSearch,
    lang: lang(),
    v4: v4(),
    onSelect: (catId) => {
      state.settingsCat = catId;
      el.settingsLayout.classList.add('is-detail');
      renderSettingsApp();
    },
  });
  renderSettingsDetail(el.settingsDetail, {
    cat: state.settingsCat,
    prefs,
    rules: state.serverRules,
    lang: lang(),
    d: t(),
    v4: v4(),
    sysInfo: buildSysInfoRows(),
    worldSources: state.worldPayload?.availableSources || [],
    techSources: state.techPayload?.availableSources || [],
    marketCatalog: state.marketsPayload?.availableInstruments || [],
    literaryMeta: state.litDb?.meta || null,
    climateSensors: listAvailableClimateSensors(state.homePayload),
    locSearchState: state.locSearchState,
    isFullscreen: isFullscreenActive(),
    onPrefChange: (section, patch) => {
      prefs[section] = { ...(prefs[section] || {}), ...patch };
      persistPrefs();
      applyLanguageToDom();
      applyAppearance();
      applyNightMode();
      renderExtraWidgets();
      if (section === 'worldNews' || section === 'techAi') renderUnifiedNews(false);
      if (section === 'dnd') {
        syncDndUi();
        if (prefs.dnd?.manualActive) { hideNotifBanner(); hideBreakingBand(); }
      }
      if (section === 'markets') void pollMarkets(true);
      if (section === 'weather') {
        renderIndoorWeatherPanel();
        renderLiteraryEnvBar();
        if (state.openSheet === 'indoor') renderIndoorSheet();
      }
      if (section === 'literaryClock') {
        applyLiteraryThemeAndChrome();
        evaluateSleepMode(new Date());
        if (state.activeTab === 'literary') renderLiteraryClock({ animate: false });
        renderLiteraryEnvBar();
      }
      if (section === 'general' && patch.units) {
        if (state.lastWeatherPayload) renderWeather(state.lastWeatherPayload, false);
        renderIndoorWeatherPanel();
        renderLiteraryEnvBar();
        if (state.openSheet === 'indoor') renderIndoorSheet();
      }
      if (section === 'location' && patch.manualTimezone !== undefined) { fmt = getFormatters(); updateClock(); }
      renderSettingsApp();
    },
    onOpenLiteraryPreview: () => {
      closeAllSheets();
      openStandaloneLiterary('home');
    },
    onLiteraryNextQuote: () => {
      state.litQuoteOffset += 1;
      closeAllSheets();
      openStandaloneLiterary('home');
      renderLiteraryClock({ animate: true });
    },
    onRuleChange: async (partial) => {
      await updateServerRules(partial);
      renderSettingsApp();
    },
    onResetSection: (sec) => {
      const next = resetV4Section(prefs, sec);
      Object.assign(prefs, next);
      persistPrefs();
      applyLanguageToDom();
      applyAppearance();
      renderSettingsApp();
    },
    onRestoreAll: () => {
      Object.assign(prefs, createDefaultV4Prefs());
      persistPrefs();
      applyLanguageToDom();
      applyAppearance();
      void pollWeather(true);
      renderSettingsApp();
    },
    onOpenWidgetEditor: () => openSheet('widgets'),
    onOpenBriefing: (period) => openBriefing(period),
    onSwitchLang: switchLanguage,
    onToggleFullscreen: () => void toggleFullscreen(),
    onToggleAppearance: (mode) => { prefs.appearance.mode = mode; persistPrefs(); applyAppearance(); renderSettingsApp(); },
    onCycleNight: () => {
      const order = ['auto', 'night', 'day'];
      prefs.appearance.nightMode = order[(order.indexOf(prefs.appearance.nightMode) + 1) % order.length];
      persistPrefs();
      applyNightMode();
      renderSettingsApp();
    },
    onLocationSearch: async (query) => {
      state.locSearchState.query = query;
      try {
        const res = await fetch(`/api/locations/search?q=${encodeURIComponent(query)}&lang=${lang()}`);
        const data = await res.json();
        state.locSearchState.results = Array.isArray(data.results) ? data.results : [];
      } catch { state.locSearchState.results = []; }
      state.locSearchState.searched = true;
      renderSettingsApp();
    },
    onSelectLocation: (loc) => {
      if (!prefs.location.saved.some((s) => s.id === loc.id)) prefs.location.saved.push(loc);
      prefs.location.homeLocationId = loc.id;
      persistPrefs();
      fmt = getFormatters();
      applyLanguageToDom();
      state.lastWeatherPayload = null;
      void pollWeather(true);
      updateClock();
      renderSettingsApp();
    },
    onSetHomeLocation: (id) => {
      prefs.location.homeLocationId = id;
      persistPrefs();
      fmt = getFormatters();
      applyLanguageToDom();
      state.lastWeatherPayload = null;
      void pollWeather(true);
      updateClock();
      renderSettingsApp();
    },
    onRemoveLocation: (id) => {
      prefs.location.saved = prefs.location.saved.filter((l) => l.id !== id);
      persistPrefs();
      renderSettingsApp();
    },
    onUseDeviceGeo: () => {
      if (!navigator.geolocation) return;
      navigator.geolocation.getCurrentPosition((pos) => {
        const custom = {
          id: `geo:${pos.coords.latitude.toFixed(2)},${pos.coords.longitude.toFixed(2)}`,
          name: lang() === 'tr' ? 'Mevcut Konum' : 'Current Location',
          country: '',
          latitude: Number(pos.coords.latitude.toFixed(4)),
          longitude: Number(pos.coords.longitude.toFixed(4)),
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/London',
        };
        if (!prefs.location.saved.some((s) => s.id === custom.id)) prefs.location.saved.push(custom);
        prefs.location.homeLocationId = custom.id;
        persistPrefs();
        fmt = getFormatters();
        applyLanguageToDom();
        void pollWeather(true);
        renderSettingsApp();
      });
    },
  });
}

/* ── Widget Editor & Extra Home Widgets ── */
function renderWidgetEditor() {
  const orient = state.widgetEditorOrient;
  el.weOrientLand.classList.toggle('is-active', orient === 'landscape');
  el.weOrientPort.classList.toggle('is-active', orient === 'portrait');
  el.widgetEditorList.replaceChildren();

  const layout = prefs.widgets[orient] || [];
  const regMap = new Map(WIDGET_REGISTRY.map((w) => [w.id, w]));

  for (const item of layout) {
    const meta = regMap.get(item.id);
    if (!meta) continue;
    const row = document.createElement('div');
    row.className = 'we-row';
    const left = document.createElement('div');
    left.className = 'we-row-left';
    const sw = document.createElement('button');
    sw.type = 'button';
    sw.className = `ios-switch${item.visible ? ' is-on' : ''}`;
    sw.addEventListener('click', () => {
      prefs.widgets[orient] = toggleWidgetVisibility(prefs.widgets[orient], item.id);
      persistPrefs();
      renderWidgetEditor();
      renderExtraWidgets();
    });
    const lbl = document.createElement('span');
    lbl.textContent = lang() === 'tr' ? meta.tr : meta.en;
    left.append(sw, lbl);

    const ctrls = document.createElement('div');
    ctrls.className = 'we-row-controls';
    const szBtn = document.createElement('button');
    szBtn.type = 'button';
    szBtn.className = 'notif-ghost-btn';
    szBtn.textContent = item.size;
    szBtn.addEventListener('click', () => {
      const idx = meta.sizes.indexOf(item.size);
      const nextSize = meta.sizes[(idx + 1) % meta.sizes.length];
      prefs.widgets[orient] = setWidgetSize(prefs.widgets[orient], item.id, nextSize);
      persistPrefs();
      renderWidgetEditor();
      renderExtraWidgets();
    });
    const up = document.createElement('button');
    up.type = 'button'; up.className = 'we-move-btn'; up.textContent = '↑';
    up.addEventListener('click', () => {
      prefs.widgets[orient] = moveWidget(prefs.widgets[orient], item.id, -1);
      persistPrefs(); renderWidgetEditor(); renderExtraWidgets();
    });
    const dn = document.createElement('button');
    dn.type = 'button'; dn.className = 'we-move-btn'; dn.textContent = '↓';
    dn.addEventListener('click', () => {
      prefs.widgets[orient] = moveWidget(prefs.widgets[orient], item.id, 1);
      persistPrefs(); renderWidgetEditor(); renderExtraWidgets();
    });
    ctrls.append(szBtn, up, dn);
    row.append(left, ctrls);
    el.widgetEditorList.appendChild(row);
  }
}

function renderExtraWidgets() {
  const orient = window.innerHeight > window.innerWidth ? 'portrait' : 'landscape';
  const layout = prefs.widgets[orient] || [];
  const visMap = new Map(layout.map((w) => [w.id, w]));

  // Toggle core 3 widgets visibility cleanly
  el.weatherWidgetBtn.hidden = visMap.get('weather')?.visible === false;
  el.aqiWidgetBtn.hidden = visMap.get('aqi')?.visible === false;
  el.precipWidgetBtn.hidden = visMap.get('precipitation')?.visible === false;

  const extras = layout.filter((w) => w.visible && !['weather', 'aqi', 'precipitation'].includes(w.id));
  el.extraWidgetsGrid.replaceChildren();
  if (extras.length === 0) {
    el.extraWidgetsGrid.hidden = true;
    return;
  }
  el.extraWidgetsGrid.hidden = false;
  const v = v4();
  const w = state.lastWeatherPayload?.data?.weather;
  for (const item of extras) {
    const meta = WIDGET_REGISTRY.find((r) => r.id === item.id);
    if (!meta) continue;
    const card = document.createElement('div');
    card.className = `extra-widget-card size-${item.size}`;
    const title = document.createElement('div'); title.className = 'extra-widget-title'; title.textContent = lang() === 'tr' ? meta.tr : meta.en;
    const val = document.createElement('div'); val.className = 'extra-widget-val';
    const sub = document.createElement('div'); sub.className = 'extra-widget-sub';

    if (item.id === 'sunTimes') {
      val.textContent = w?.sunrise ? formatApiClock(w.sunrise) : '—';
      sub.textContent = w?.sunset ? `${v.sunSetLabel}: ${formatApiClock(w.sunset)}` : v.widgetNotConnected;
    } else if (item.id === 'bambuPrinter') {
      const b = (state.homePayload?.devices || []).find((x) => x.id === 'bambu-a1');
      val.textContent = b?.telemetry?.nozzleTemp !== null && b?.telemetry?.nozzleTemp !== undefined ? `${b.telemetry.nozzleTemp}°C` : v.widgetNotConnected;
      sub.textContent = b?.adapterState === 'live' ? (v.bambuPhaseLabels[b.telemetry?.canonicalState?.toLowerCase()] || b.telemetry?.canonicalState || 'Live') : v.widgetSetupHint;
    } else if (item.id === 'indoorHumidity' || item.id === 'indoorTemp') {
      const h = (state.homePayload?.devices || []).find((x) => x.id === 'bambulab-humidity');
      if (h?.adapterState === 'live' && h.sensor) {
        val.textContent = item.id === 'indoorHumidity' ? formatPercent(h.sensor.humidityPercent, 0) : formatTemp(h.sensor.temperatureC);
        sub.textContent = formatRelativeTime(h.sensor.observedAt);
      } else {
        val.textContent = v.widgetNotConnected;
        sub.textContent = v.widgetSetupHint;
      }
    } else if (item.id === 'markets') {
      const m = state.marketsPayload?.items?.[0];
      val.textContent = m?.price ? `${m.price.toFixed(m.decimals)}${m.unit || ''}` : '—';
      sub.textContent = m ? m.label : v.widgetSetupHint;
    } else if (item.id === 'worldHeadlines') {
      val.textContent = '';
      sub.textContent = state.worldPayload?.items?.[0]?.title || '—';
    } else if (item.id === 'techHeadlines') {
      val.textContent = '';
      sub.textContent = state.techPayload?.items?.[0]?.title || '—';
    } else if (item.id === 'serverHealth') {
      val.textContent = state.systemPayload?.server?.cpuPercent !== null && state.systemPayload?.server?.cpuPercent !== undefined ? formatPercent(state.systemPayload.server.cpuPercent, 0) : '—';
      sub.textContent = state.systemPayload?.internet?.online ? t().onlineLabel : t().offlineLabel;
    } else {
      val.textContent = v.widgetNotConnected;
      sub.textContent = v.widgetSetupHint;
    }
    card.append(title, val, sub);
    el.extraWidgetsGrid.appendChild(card);
  }
}

/* ── Morning / Evening Briefing ── */
function openBriefing(period = 'morning', dueKey = null) {
  const loc = getActiveHomeLocation(prefs);
  const b = buildBriefing({
    period,
    lang: lang(),
    locationName: loc.name,
    weatherPayload: state.lastWeatherPayload,
    worldItems: state.worldPayload?.items || [],
    marketsItems: state.marketsPayload?.items || [],
    homePayload: state.homePayload,
  });
  state.activeBriefingKey = dueKey;
  el.briefingSub.textContent = b.subtitle;
  el.briefingTitle.textContent = b.title;
  el.briefingList.replaceChildren();
  if (b.lines.length === 0) {
    const li = document.createElement('li'); li.textContent = v4().briefingNoData;
    el.briefingList.appendChild(li);
  } else {
    for (const line of b.lines) {
      const li = document.createElement('li'); li.textContent = line.text;
      el.briefingList.appendChild(li);
    }
  }
  openSheet('briefing');
}

/* ── Weather, AQI, Article Sheets ── */
function aqiMarkerPercent(eaqi) {
  if (typeof eaqi !== 'number' || !Number.isFinite(eaqi)) return 0;
  return Math.max(2, Math.min(98, (Math.max(0, Math.min(120, eaqi)) / 120) * 100));
}

function renderPrecipMiniChart(hourly) {
  el.precipMiniChart.replaceChildren();
  const list = Array.isArray(hourly) ? hourly.slice(0, 7) : [];
  for (const h of list) {
    const col = document.createElement('div'); col.className = 'precip-bar-col';
    const track = document.createElement('div'); track.className = 'precip-bar-track';
    const fill = document.createElement('div'); fill.className = 'precip-bar-fill';
    const prob = typeof h.precipitationProbabilityPercent === 'number' ? Math.max(0, Math.min(100, h.precipitationProbabilityPercent)) : 0;
    const boost = typeof h.precipitationMm === 'number' && h.precipitationMm > 0 ? Math.max(prob, Math.min(100, Math.round(h.precipitationMm * 35))) : prob;
    fill.style.height = `${boost > 0 ? Math.max(12, boost) : 6}%`;
    fill.style.opacity = boost > 0 ? '1' : '0.35';
    track.appendChild(fill);
    const lbl = document.createElement('span'); lbl.className = 'precip-bar-lbl';
    lbl.textContent = typeof h.time === 'string' ? h.time.slice(11, 13) : '';
    col.append(track, lbl);
    el.precipMiniChart.appendChild(col);
  }
}

function renderWeatherSheet() {
  const d = t();
  const payload = state.lastWeatherPayload;
  const w = payload?.data?.weather || null;
  el.weatherSheetHero.replaceChildren();
  el.weatherHourlyList.replaceChildren();
  if (!w) { el.weatherSheetHero.textContent = d.weatherWaiting; el.weatherSheetMeta.textContent = d.offlineLast; return; }
  const condLabel = lang() === 'en' && typeof w.weatherCode === 'number' ? WMO_EN.get(w.weatherCode) || w.conditionLabel : w.conditionLabel;
  const left = document.createElement('div');
  const temp = document.createElement('div'); temp.className = 'ws-hero-temp'; temp.textContent = formatTemp(w.temperatureC);
  const cond = document.createElement('div'); cond.className = 'ws-hero-cond'; cond.textContent = condLabel || '—';
  const meta = document.createElement('div'); meta.className = 'ws-hero-meta';
  meta.textContent = `${d.feelsLike} ${formatTemp(w.apparentTemperatureC)} • ${d.humidity} ${formatPercent(w.humidityPercent, 0)} • ${d.wind} ${formatWind(w.windSpeedKmh)}`;
  left.append(temp, cond, meta);
  const art = document.createElement('div'); art.className = 'weather-art-wrap';
  art.innerHTML = weatherSvg(resolveWeatherIcon(w.conditionIcon, w.observedAt, w.isDay));
  el.weatherSheetHero.append(left, art);
  for (const h of Array.isArray(w.hourlyForecast) ? w.hourlyForecast : []) {
    const card = document.createElement('div'); card.className = 'hourly-item';
    const time = document.createElement('div'); time.className = 'hourly-time'; time.textContent = typeof h.time === 'string' ? h.time.slice(11, 16) : '—';
    const icon = document.createElement('div'); icon.className = 'hourly-icon'; icon.innerHTML = weatherSvg(resolveWeatherIcon(h.conditionIcon, h.time));
    const tVal = document.createElement('div'); tVal.className = 'hourly-temp'; tVal.textContent = formatTemp(h.temperatureC);
    const rain = document.createElement('div'); rain.className = 'hourly-rain'; rain.textContent = h.precipitationProbabilityPercent !== null ? formatPercent(h.precipitationProbabilityPercent, 0) : '—';
    const wind = document.createElement('div'); wind.className = 'hourly-wind'; wind.textContent = formatWind(h.windSpeedKmh);
    card.append(time, icon, tVal, rain, wind);
    el.weatherHourlyList.appendChild(card);
  }
  el.weatherSheetMeta.textContent = `${payload?.source || 'Open-Meteo'} • ${d.observedPrefix}: ${formatApiClock(w.observedAt)}${w.sunrise ? ` • ↑${formatApiClock(w.sunrise)} ↓${formatApiClock(w.sunset)}` : ''}`;
}

function renderAqiSheet() {
  const d = t();
  const payload = state.lastWeatherPayload;
  const aqi = payload?.data?.airQuality || null;
  el.aqiSheetHero.replaceChildren(); el.aqiSheetLegend.replaceChildren();
  const valRow = document.createElement('div'); valRow.className = 'aqi-hero-top';
  const left = document.createElement('div');
  const val = document.createElement('div'); val.className = 'aqi-hero-val'; val.textContent = aqi?.europeanAqi != null ? `${Math.round(aqi.europeanAqi)}` : '—';
  const lbl = document.createElement('div'); lbl.className = `ws-hero-cond tone-${aqi?.europeanAqiTone || 'muted'}`;
  lbl.textContent = aqi ? (lang() === 'en' ? AQI_EN.get(aqi.europeanAqiTone || 'muted') || aqi.europeanAqiLabel : aqi.europeanAqiLabel) : (lang() === 'en' ? 'No data' : 'Veri yok');
  left.append(val, lbl);
  const pm = document.createElement('div'); pm.className = 'env-sub'; pm.textContent = `PM2.5 ${formatNumber(aqi?.pm25, 1)} µg/m³`;
  valRow.append(left, pm);
  const scaleWrap = document.createElement('div'); scaleWrap.className = 'aqi-scale-wrap';
  scaleWrap.innerHTML = `<div class="aqi-scale-track"><span class="seg seg-good"></span><span class="seg seg-fair"></span><span class="seg seg-mod"></span><span class="seg seg-poor"></span><span class="seg seg-vpoor"></span><span class="seg seg-ext"></span></div><span class="aqi-scale-dot" style="left:${aqiMarkerPercent(aqi?.europeanAqi)}%"></span>`;
  el.aqiSheetHero.append(valRow, scaleWrap);
  const swatch = { good: '#22c55e', fair: '#84cc16', moderate: '#facc15', poor: '#f97316', 'very-poor': '#ef4444', extreme: '#a855f7' };
  for (const band of AQI_LEVELS[lang()] || AQI_LEVELS.en) {
    const row = document.createElement('div'); row.className = 'aqi-legend-row';
    const sw = document.createElement('span'); sw.className = 'aqi-legend-swatch'; sw.style.background = swatch[band.tone];
    const r = document.createElement('span'); r.style.color = 'var(--text-muted)'; r.textContent = band.range;
    const n = document.createElement('strong'); n.textContent = band.label;
    const desc = document.createElement('span'); desc.style.color = 'var(--text-soft)'; desc.textContent = band.desc;
    row.append(sw, r, n, desc);
    el.aqiSheetLegend.appendChild(row);
  }
  el.aqiSheetMeta.textContent = aqi?.observedAt ? `${payload?.source || 'Open-Meteo'} • ${d.measuredPrefix}: ${formatApiClock(aqi.observedAt)}` : d.offlineLast;
}

function openArticleSheet(item, { isBreaking = false } = {}) {
  const d = t();
  el.articleSheetSource.textContent = isBreaking ? item.sourceLabel || 'BBC News' : item.source || d.defaultSource;
  el.articleSheetTime.textContent = item.publishedAt ? `${formatRelativeTime(item.publishedAt)} • ${formatApiClock(item.publishedAt)}` : item.year ? `${item.year}` : '';
  el.articleSheetTitle.textContent = item.title || item.text || '';
  el.articleSheetBody.textContent = item.description?.trim() ? item.description.trim() : d.noExtraSummary;
  const img = safeNewsImageUrl(item.imageUrl);
  if (img) { el.articleSheetImg.src = img; el.articleSheetImg.hidden = false; el.articleSheetImg.onerror = () => { el.articleSheetImg.hidden = true; }; }
  else { el.articleSheetImg.hidden = true; el.articleSheetImg.removeAttribute('src'); }
  const href = safeExternalUrl(isBreaking ? item.link : item.url);
  if (href) { el.articleSheetLink.href = href; el.articleSheetLink.hidden = false; } else el.articleSheetLink.hidden = true;
  openSheet('article');
}

/* ── Weather, Breaking, News, Markets ── */
function updateConnectionAlert(show, text = '') {
  el.connectionAlertPill.hidden = !show;
  if (text) el.connectionAlertText.textContent = text;
  syncTopbarAlertClass();
}

function renderWeather(payload, networkError = false) {
  const d = t();
  if (networkError || !navigator.onLine) {
    updateConnectionAlert(true, d.offlineShort);
    return;
  }
  state.lastWeatherPayload = payload;
  const w = payload?.data?.weather || null;
  const aqi = payload?.data?.airQuality || null;
  updateConnectionAlert(payload?.status === 'offline', d.offlineShort);
  if (w) {
    state.lastIsDay = w.isDay;
    el.weatherIcon.innerHTML = weatherSvg(resolveWeatherIcon(w.conditionIcon, w.observedAt, w.isDay));
    el.tempValue.textContent = formatTemp(w.temperatureC);
    el.weatherCondition.textContent = lang() === 'en' && typeof w.weatherCode === 'number' ? WMO_EN.get(w.weatherCode) || w.conditionLabel : w.conditionLabel || '—';
    el.feelsValue.textContent = formatTemp(w.apparentTemperatureC);
    el.humidityValue.textContent = formatPercent(w.humidityPercent, 0);
    el.windValue.textContent = formatWind(w.windSpeedKmh);
    el.precipValue.textContent = formatNumber(w.precipitationMm, 1);
    el.precipProb.textContent = w.precipitationProbabilityPercent !== null ? formatPercent(w.precipitationProbabilityPercent, 0) : '—';
    renderPrecipMiniChart(w.hourlyForecast);
  }
  if (aqi) {
    el.aqiValue.textContent = aqi.europeanAqi != null ? `${Math.round(aqi.europeanAqi)}` : '—';
    el.aqiBadge.textContent = lang() === 'en' ? AQI_EN.get(aqi.europeanAqiTone || 'muted') || aqi.europeanAqiLabel : aqi.europeanAqiLabel || '—';
    el.aqiBadge.className = `aqi-status tone-${aqi.europeanAqiTone || 'muted'}`;
    el.pm25Value.textContent = formatNumber(aqi.pm25, 1);
    el.aqiScaleDot.style.left = `${aqiMarkerPercent(aqi.europeanAqi)}%`;
  }
  if (state.openSheet === 'weather') renderWeatherSheet();
  if (state.openSheet === 'aqi') renderAqiSheet();
  renderExtraWidgets();
  applyNightMode();
}

async function pollWeather(force = false) {
  clearTimeout(state.weatherRetryTimer);
  state.weatherRetryTimer = null;
  const loc = getActiveHomeLocation(prefs);
  const qs = new URLSearchParams();
  if (force) qs.set('refresh', '1');
  if (loc && loc.id !== 'gb:nottingham') {
    qs.set('lat', String(loc.latitude));
    qs.set('lon', String(loc.longitude));
    qs.set('name', loc.name);
    if (loc.timezone) qs.set('tz', loc.timezone);
  }
  const scheduleFastRetry = () => {
    if (!state.lastWeatherPayload?.data?.weather && (state.weatherFastRetries || 0) < 3) {
      state.weatherFastRetries = (state.weatherFastRetries || 0) + 1;
      state.weatherRetryTimer = setTimeout(() => {
        if (!document.hidden && !state.isSleeping) void pollWeather(false);
      }, 8000);
    }
  };
  try {
    const res = await fetch(`/api/weather${qs.toString() ? `?${qs}` : ''}`, { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const payload = await res.json();
    if (payload?.data?.weather) state.weatherFastRetries = 0;
    else scheduleFastRetry();
    renderWeather(payload, false);
  } catch {
    renderWeather(null, true);
    scheduleFastRetry();
  }
}

function hideBreakingBand() {
  clearTimeout(state.breakingTimer);
  state.breakingTimer = null;
  state.breakingActive = false;
  el.breakingBand.hidden = true;
}

function showNextBreaking() {
  if (state.breakingActive) return;
  if (prefs.dnd?.manualActive) return;
  const item = state.breakingQueue.shift();
  if (!item) return;
  exitAmbient();
  state.breakingActive = true;
  markBreakingSeen(item.id);
  el.breakingSource.textContent = item.sourceLabel || 'BBC News';
  el.breakingTime.textContent = formatApiClock(item.publishedAt);
  el.breakingTitle.textContent = item.title;
  el.breakingBand.hidden = false;
  const ms = state.breakingDisplayMs;
  el.breakingProgress.style.transition = 'none';
  el.breakingProgress.style.transform = 'scaleX(1)';
  requestAnimationFrame(() => requestAnimationFrame(() => {
    el.breakingProgress.style.transition = `transform ${ms}ms linear`;
    el.breakingProgress.style.transform = 'scaleX(0)';
  }));
  state.breakingTimer = setTimeout(() => { hideBreakingBand(); if (state.breakingQueue.length > 0) setTimeout(showNextBreaking, 1500); }, ms);
}

async function pollBreaking() {
  const d = t();
  try {
    const res = await fetch('/api/breaking', { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const payload = await res.json();
    if (typeof payload.displayDurationMs === 'number' && payload.displayDurationMs >= 10_000) state.breakingDisplayMs = payload.displayDurationMs;
    if (payload.offline) { state.bbcStatusText = d.bbcOffline; return; }
    const items = Array.isArray(payload.items) ? payload.items : [];
    state.activeBreakingItems = items;
    if (el.tabNewsDot) el.tabNewsDot.hidden = items.length === 0;
    state.bbcStatusText = items.length > 0 ? d.bbcBreakingCount(items.length) : `${payload.status === 'degraded' ? d.bbcPartial : d.bbcMonitoring} (${formatApiClock(payload.checkedAt)})`;
    const queued = new Set(state.breakingQueue.map((q) => q.id));
    for (const it of items) {
      if (!it?.id || isBreakingSeen(it.id) || queued.has(it.id)) continue;
      state.breakingQueue.push(it); queued.add(it.id);
    }
    if (!state.breakingActive && state.breakingQueue.length > 0) showNextBreaking();
  } catch { state.bbcStatusText = d.bbcOffline; }
}

function makeMetaLine(item, { badgeText = null, badgeClass = '', isBreaking = false, isLead = false } = {}) {
  const d = t();
  const meta = document.createElement('div'); meta.className = 'news-meta-line';
  if (isLead && !isBreaking) { const k = document.createElement('span'); k.className = 'editorial-kicker'; k.textContent = d.leadBadge; meta.appendChild(k); }
  const src = document.createElement('span'); src.className = 'news-source'; src.textContent = isBreaking ? item.sourceLabel || 'BBC News' : item.source || d.defaultSource; meta.appendChild(src);
  if (!isBreaking && item.isAi) { const ai = document.createElement('span'); ai.className = 'news-ai-dot'; ai.textContent = 'AI'; meta.appendChild(ai); }
  if (badgeText) { const p = document.createElement('span'); p.className = `news-cat-pill ${badgeClass}`; p.textContent = badgeText; meta.appendChild(p); }
  const tm = document.createElement('span'); tm.textContent = item.publishedAt ? formatRelativeTime(item.publishedAt) : item.year ? `${item.year}` : ''; meta.appendChild(tm);
  return meta;
}

function buildCompactRow(item, opts = {}) {
  const row = document.createElement('button'); row.type = 'button';
  row.className = opts.isBreaking ? 'editorial-row news-row-breaking' : 'editorial-row';
  const main = document.createElement('div'); main.className = 'editorial-row-main';
  main.appendChild(makeMetaLine(item, opts));
  const title = document.createElement('h3'); title.className = 'editorial-row-title'; title.textContent = item.title || item.text || '';
  main.appendChild(title); row.appendChild(main);
  const imgUrl = !opts.isBreaking ? safeNewsImageUrl(item.imageUrl) : null;
  if (imgUrl) {
    const img = document.createElement('img'); img.className = 'editorial-row-thumb'; img.src = imgUrl; img.alt = ''; img.loading = 'lazy'; img.decoding = 'async'; img.referrerPolicy = 'no-referrer'; img.onerror = () => img.remove();
    row.appendChild(img);
  }
  row.addEventListener('click', (e) => { e.stopPropagation(); openArticleSheet(item, opts); });
  return row;
}

function renderEditorialFeed(container, items, { emptyText = '', badgeFn = null } = {}) {
  const d = t();
  container.replaceChildren();
  if (!Array.isArray(items) || items.length === 0) {
    const empty = document.createElement('div'); empty.className = 'feed-empty'; empty.textContent = emptyText;
    container.appendChild(empty); return;
  }
  const lead = items[0];
  const leadOpts = badgeFn ? badgeFn(lead) : {};
  const hero = document.createElement('button'); hero.type = 'button'; hero.className = 'editorial-hero';
  const leadImg = safeNewsImageUrl(lead.imageUrl);
  if (leadImg) {
    hero.classList.add('has-media');
    const m = document.createElement('div'); m.className = 'editorial-hero-media';
    const img = document.createElement('img'); img.src = leadImg; img.alt = ''; img.loading = 'eager'; img.decoding = 'async'; img.referrerPolicy = 'no-referrer'; img.onerror = () => { m.remove(); hero.classList.remove('has-media'); };
    m.appendChild(img); hero.appendChild(m);
  }
  const b = document.createElement('div'); b.className = 'editorial-hero-body';
  b.appendChild(makeMetaLine(lead, { ...leadOpts, isLead: true }));
  const ht = document.createElement('h3'); ht.className = 'editorial-hero-title'; ht.textContent = lead.title || ''; b.appendChild(ht);
  if (lead.description?.trim()) { const hs = document.createElement('p'); hs.className = 'editorial-hero-summary'; hs.textContent = lead.description.trim(); b.appendChild(hs); }
  hero.appendChild(b);
  hero.addEventListener('click', (e) => { e.stopPropagation(); openArticleSheet(lead, leadOpts); });
  container.appendChild(hero);

  const sec = items.slice(1, 5);
  if (sec.length > 0) {
    const grid = document.createElement('div'); grid.className = 'editorial-secondary-grid';
    for (const item of sec) {
      const opts = badgeFn ? badgeFn(item) : {};
      const card = document.createElement('button'); card.type = 'button'; card.className = 'editorial-card';
      const si = safeNewsImageUrl(item.imageUrl);
      if (si) {
        const m = document.createElement('div'); m.className = 'editorial-card-media';
        const img = document.createElement('img'); img.src = si; img.alt = ''; img.loading = 'lazy'; img.decoding = 'async'; img.referrerPolicy = 'no-referrer'; img.onerror = () => m.remove();
        m.appendChild(img); card.appendChild(m);
      }
      const cb = document.createElement('div'); cb.className = 'editorial-card-body';
      cb.appendChild(makeMetaLine(item, opts));
      const ct = document.createElement('h3'); ct.className = 'editorial-card-title'; ct.textContent = item.title || ''; cb.appendChild(ct);
      if (!si && item.description?.trim()) { const cs = document.createElement('p'); cs.className = 'editorial-card-summary'; cs.textContent = item.description.trim(); cb.appendChild(cs); }
      card.appendChild(cb);
      card.addEventListener('click', (e) => { e.stopPropagation(); openArticleSheet(item, opts); });
      grid.appendChild(card);
    }
    container.appendChild(grid);
  }
  const rest = items.slice(5);
  if (rest.length > 0) {
    const h = document.createElement('div'); h.className = 'editorial-section-head'; h.textContent = d.latestListTitle; container.appendChild(h);
    const listWrap = document.createElement('div'); listWrap.className = 'editorial-compact-list';
    for (const item of rest) listWrap.appendChild(buildCompactRow(item, badgeFn ? badgeFn(item) : {}));
    container.appendChild(listWrap);
  }
}

function renderBanner(bannerEl, payload, networkError) {
  const d = t();
  if (networkError || !navigator.onLine) { bannerEl.hidden = false; bannerEl.classList.add('is-offline'); bannerEl.textContent = d.offlineBanner; return; }
  if (!payload) { bannerEl.hidden = true; return; }
  if (payload.status === 'offline') { bannerEl.hidden = false; bannerEl.classList.add('is-offline'); bannerEl.textContent = d.unreachableBanner; }
  else if (payload.status === 'stale') { bannerEl.hidden = false; bannerEl.classList.remove('is-offline'); bannerEl.textContent = d.staleBanner(formatApiClock(payload.fetchedAt)); }
  else if (payload.status === 'partial') { const failed = (payload.sources || []).filter((s) => !s.ok).map((s) => s.name); bannerEl.hidden = false; bannerEl.classList.remove('is-offline'); bannerEl.textContent = d.partialBanner(failed.join(', ')); }
  else bannerEl.hidden = true;
}

function renderUnifiedNews(networkError = false) {
  syncNewsControlsUi();
  const section = getNewsSection();
  const worldActive = state.worldPayload;
  const techActive = state.techPayload;
  const bannerPayload = section === 'tech' ? techActive : worldActive || techActive;
  renderBanner(el.newsBanner, bannerPayload, networkError);

  const breaking = (worldActive?.breaking?.length ? worldActive.breaking : state.activeBreakingItems) || [];
  if (el.tabNewsDot) el.tabNewsDot.hidden = breaking.length === 0;
  if (el.newsBreakingList && el.newsBreakingWrap) {
    el.newsBreakingList.replaceChildren();
    if (section !== 'tech' && breaking.length > 0) {
      el.newsBreakingWrap.hidden = false;
      for (const b of breaking) el.newsBreakingList.appendChild(buildCompactRow(b, { isBreaking: true }));
    } else {
      el.newsBreakingWrap.hidden = true;
    }
  }

  const worldRanked = filterAndRankWorldNews(worldActive?.items || [], prefs.worldNews);
  const techRanked = filterAndRankTechNews(techActive?.items || [], prefs.techAi);

  let items = [];
  let emptyText = v4().newsEmptyFiltered;
  if (section === 'world') {
    items = worldRanked;
    emptyText = networkError ? t().worldOffline : v4().newsEmptyFiltered;
  } else if (section === 'tech') {
    items = techRanked;
    emptyText = prefs.techAi.aiOnly ? t().techAiEmpty : v4().newsEmptyFiltered;
  } else {
    const merged = mergeNewsFeeds(worldRanked, techRanked);
    items = prefs.techAi.aiOnly ? merged.filter((it) => Boolean(it.isAi)) : merged;
    emptyText = prefs.techAi.aiOnly ? t().techAiEmpty : (networkError ? t().worldOffline : v4().newsEmptyFiltered);
  }

  renderEditorialFeed(el.newsList, items, { emptyText });

  const latestTs = Math.max(
    Date.parse(worldActive?.fetchedAt || '') || 0,
    Date.parse(techActive?.fetchedAt || '') || 0
  );
  const aiCount = typeof techActive?.aiCount === 'number'
    ? techActive.aiCount
    : (techActive?.items || []).filter((i) => i.isAi).length;
  if (el.newsUpdated) {
    if (latestTs > 0) {
      const tsStr = formatApiClock(new Date(latestTs).toISOString());
      el.newsUpdated.textContent = section === 'world' ? tsStr : `${tsStr} • ${aiCount} AI`;
    } else {
      el.newsUpdated.textContent = networkError ? t().offlineLabel : '—';
    }
  }
}

async function pollAllNews(force = false) {
  if (el.newsRefresh) el.newsRefresh.disabled = true;
  try {
    const q = `lang=${lang()}${force ? '&refresh=1' : ''}`;
    const [wRes, tRes] = await Promise.allSettled([
      fetch(`/api/news/world?${q}`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`)))),
      fetch(`/api/news/tech?${q}`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`)))),
    ]);
    let anyOk = false;
    if (wRes.status === 'fulfilled') {
      state.worldPayload = wRes.value;
      state.lastFetched.world = Date.now();
      anyOk = true;
    }
    if (tRes.status === 'fulfilled') {
      state.techPayload = tRes.value;
      state.lastFetched.tech = Date.now();
      anyOk = true;
    }
    renderUnifiedNews(!anyOk);
  } catch {
    renderUnifiedNews(true);
  } finally {
    if (el.newsRefresh) el.newsRefresh.disabled = false;
  }
}

function buildSparklineSvg(points, isUp) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 120 28');
  svg.setAttribute('class', 'market-spark');
  if (!Array.isArray(points) || points.length < 2) return svg;
  const min = Math.min(...points); const max = Math.max(...points); const span = max - min || 1;
  const coords = points.map((v, i) => `${((i / (points.length - 1)) * 118 + 1).toFixed(1)},${(25 - ((v - min) / span) * 22).toFixed(1)}`);
  const poly = document.createElementNS(ns, 'polyline');
  poly.setAttribute('fill', 'none'); poly.setAttribute('stroke', isUp === true ? '#4ade80' : isUp === false ? '#fb7185' : '#94a3b8');
  poly.setAttribute('stroke-width', '2'); poly.setAttribute('stroke-linecap', 'round'); poly.setAttribute('points', coords.join(' '));
  svg.appendChild(poly); return svg;
}

function renderMarkets(payload, networkError = false) {
  if (payload) state.marketsPayload = payload;
  const active = payload || state.marketsPayload;
  renderBanner(el.marketsBanner, active, networkError);
  el.marketsGrid.replaceChildren();
  const items = Array.isArray(active?.items) ? active.items : [];
  if (items.length === 0) {
    const e = document.createElement('div'); e.className = 'feed-empty'; e.style.gridColumn = '1 / -1';
    e.textContent = networkError ? t().marketsOffline : t().marketsEmpty;
    el.marketsGrid.appendChild(e);
  } else {
    for (const item of items) {
      const card = document.createElement('article'); card.className = 'market-card';
      const head = document.createElement('div'); head.className = 'market-head';
      const label = document.createElement('div'); label.className = 'market-label'; label.textContent = item.id === 'gold' ? t().goldLabel : item.label;
      const pct = document.createElement('span');
      const isUp = typeof item.changePercent === 'number' && item.changePercent > 0 ? true : typeof item.changePercent === 'number' && item.changePercent < 0 ? false : null;
      pct.className = `market-change ${isUp === true ? 'is-up' : isUp === false ? 'is-down' : 'is-flat'}`;
      pct.textContent = typeof item.changePercent === 'number' ? `${item.changePercent > 0 ? '+' : ''}${formatNumber(item.changePercent, 2)}%` : '—';
      head.append(label, pct);
      const price = document.createElement('div'); price.className = 'market-price';
      price.textContent = item.price !== null ? `${item.unit === '$' ? '$' : ''}${formatNumber(item.price, item.decimals)}${item.unit === '₺' ? ' ₺' : ''}` : '—';
      card.append(head, price, buildSparklineSvg(item.sparkline, isUp));
      if (item.secondary && typeof item.secondary.value === 'number') {
        const sec = document.createElement('div'); sec.className = 'market-secondary';
        sec.textContent = `${lang() === 'en' ? t().gramGoldLabel : item.secondary.label}: ${formatNumber(item.secondary.value, 0)} ${item.secondary.unit}`;
        card.appendChild(sec);
      }
      const foot = document.createElement('div'); foot.className = 'market-foot';
      const diff = document.createElement('span'); diff.textContent = typeof item.change === 'number' ? `${item.change > 0 ? '+' : ''}${formatNumber(item.change, item.decimals)}` : '—';
      const ts = document.createElement('span'); ts.textContent = item.marketTime ? `${t().marketDataTime}: ${formatApiClock(item.marketTime)}` : '—';
      foot.append(diff, ts); card.appendChild(foot);
      el.marketsGrid.appendChild(card);
    }
  }
  el.marketsUpdated.textContent = active?.fetchedAt ? formatApiClock(active.fetchedAt) : '—';
  renderExtraWidgets();
}

async function pollMarkets(force = false) {
  el.marketsRefresh.disabled = true;
  try {
    const syms = (prefs.markets.watchlist || []).join(',');
    const range = prefs.markets.range || '1d';
    const qs = new URLSearchParams();
    if (syms) qs.set('symbols', syms);
    if (range) qs.set('range', range);
    if (force) qs.set('refresh', '1');
    const res = await fetch(`/api/markets?${qs}`, { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    state.lastFetched.markets = Date.now();
    renderMarkets(await res.json(), false);
  } catch { renderMarkets(null, true); }
  finally { el.marketsRefresh.disabled = false; }
}

/* ── Sub-apps: Nottingham, Live World, My Home, Family, Discover, System ── */
function renderNottingham(payload, networkError = false) {
  if (payload) state.nottPayload = payload;
  const active = payload || state.nottPayload;
  renderBanner(el.nottBanner, active, networkError);
  const all = Array.isArray(active?.items) ? active.items : [];
  const list = state.nottFilter === 'all' ? all : all.filter((i) => i.category === state.nottFilter);
  const d = t();
  const bMap = { traffic: [d.filterTraffic, 'is-traffic'], events: [d.filterEvents, 'is-events'], local: [d.filterLocal, ''] };
  renderEditorialFeed(el.nottList, list, { emptyText: d.nottEmpty, badgeFn: (it) => ({ badgeText: (bMap[it.category] || [d.filterLocal])[0], badgeClass: (bMap[it.category] || ['', ''])[1] }) });
  if (active?.counts) el.tileSubNottingham.textContent = `${active.counts.traffic || 0} ${d.filterTraffic.toLowerCase()} • ${active.counts.events || 0} ${d.filterEvents.toLowerCase()}`;
  el.nottUpdated.textContent = active?.fetchedAt ? formatApiClock(active.fetchedAt) : '—';
}
async function pollNottingham(force = false) {
  el.nottRefresh.disabled = true;
  try { const res = await fetch(force ? '/api/nottingham?refresh=1' : '/api/nottingham', { cache: 'no-store' }); if (!res.ok) throw new Error(); state.lastFetched.nottingham = Date.now(); renderNottingham(await res.json(), false); }
  catch { renderNottingham(null, true); } finally { el.nottRefresh.disabled = false; }
}

function handleMapSelect(sel) {
  const d = t(); state.mapSelectedKey = sel.key;
  if (sel.type === 'plane') el.liveworldSelBody.textContent = d.mapFlightDetail(sel.item);
  else if (sel.type === 'quake') el.liveworldSelBody.textContent = d.mapQuakeDetail(sel.item, sel.item.time ? formatApiClock(sel.item.time) : '—');
  else if (sel.type === 'iss') el.liveworldSelBody.textContent = d.mapIssDetail(sel.item, formatApiClock(sel.item.timestamp));
  drawLiveWorld();
}
function drawLiveWorld() {
  const data = state.liveWorldPayload;
  renderLiveWorldMap({ svg: el.liveworldSvg, mode: state.mapMode, layers: state.mapLayers, data, selectedKey: state.mapSelectedKey, onSelect: handleMapSelect });
  el.liveworldSummary.replaceChildren();
  const d = t();
  for (const c of [
    { label: d.statAircraft, val: data?.aircraft?.status === 'offline' ? '—' : `${data?.aircraft?.count ?? 0}`, sub: data?.aircraft?.status === 'ok' ? d.liveOpenSky : d.liveUnreachable },
    { label: d.statQuakes, val: data?.earthquakes?.status === 'offline' ? '—' : `${data?.earthquakes?.count ?? 0}`, sub: data?.earthquakes?.status === 'ok' ? d.liveUsgs : d.liveUnreachable },
    { label: d.statIss, val: data?.iss?.data ? `${data.iss.data.lat.toFixed(1)}°` : '—', sub: data?.iss?.data ? `${data.iss.data.lon.toFixed(1)}°` : d.liveUnreachable },
  ]) {
    const box = document.createElement('div'); box.className = 'mini-stat';
    box.innerHTML = `<div class="mini-stat-label">${c.label}</div><div class="mini-stat-val">${c.val}</div><div class="mini-stat-sub">${c.sub}</div>`;
    el.liveworldSummary.appendChild(box);
  }
}
async function pollLiveWorld(force = false) {
  el.liveworldRefresh.disabled = true;
  try { const res = await fetch(force ? '/api/live-world?refresh=1' : '/api/live-world', { cache: 'no-store' }); if (!res.ok) throw new Error(); state.lastFetched.liveworld = Date.now(); state.liveWorldPayload = await res.json(); el.liveworldUpdated.textContent = formatApiClock(state.liveWorldPayload.fetchedAt); drawLiveWorld(); }
  catch { el.liveworldUpdated.textContent = t().offlineLabel; drawLiveWorld(); } finally { el.liveworldRefresh.disabled = false; }
}

function adapterBadgeInfo(item) {
  const d = t(); const s = item.adapterState || item.status;
  if (s === 'live') return ['is-up', d.badgeLive];
  if (s === 'stale') return ['is-auth', d.badgeStale];
  if (s === 'pairing_required') return ['is-auth', d.badgePairingRequired];
  if (s === 'waiting_for_report') return ['is-ready', d.badgeWaitingReport];
  if (s === 'protected_lan') return ['is-auth', d.badgeProtectedLan];
  if (s === 'auth_required') return ['is-auth', d.badgeAuth];
  if (s === 'ready_unconfigured') return ['is-ready', d.badgeReady];
  if (s === 'error') return ['is-down', d.badgeError];
  if (s === 'empty') return ['is-off', d.badgeEmpty];
  return ['is-off', d.badgeOffline];
}
function localizeBambuState(rawState, fallback) {
  const tbl = BAMBU_STATES[lang()] || BAMBU_STATES.en;
  return (rawState && tbl[rawState]) || fallback || tbl.IDLE;
}
function appendSubMetric(grid, label, value) {
  const c = document.createElement('div'); c.className = 'sub-metric';
  const l = document.createElement('div'); l.className = 'sub-metric-label'; l.textContent = label;
  const v = document.createElement('div'); v.className = 'sub-metric-val'; v.textContent = value;
  c.append(l, v); grid.appendChild(c);
}
function buildHumiditySparklineSvg(history24h, threshold, alertEnabled) {
  const pts = Array.isArray(history24h) ? history24h.map((p) => ({ ts: Date.parse(p?.t || ''), h: typeof p?.humidityPercent === 'number' ? p.humidityPercent : null })).filter((p) => Number.isFinite(p.ts) && p.h !== null) : [];
  if (pts.length < 2) return null;
  const W = 280; const H = 64; const PAD = 6;
  const minTs = pts[0].ts; const maxTs = pts[pts.length - 1].ts; const spanTs = Math.max(1, maxTs - minTs);
  const vals = pts.map((p) => p.h); if (alertEnabled) vals.push(threshold);
  const minH = Math.max(0, Math.floor(Math.min(...vals) - 4)); const maxH = Math.min(100, Math.ceil(Math.max(...vals) + 4)); const spanH = Math.max(10, maxH - minH);
  const toX = (ts) => PAD + ((ts - minTs) / spanTs) * (W - PAD * 2); const toY = (h) => H - PAD - ((h - minH) / spanH) * (H - PAD * 2);
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg'); svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('class', 'humidity-sparkline'); svg.setAttribute('preserveAspectRatio', 'none');
  if (alertEnabled) { const ty = toY(threshold); const ln = document.createElementNS(ns, 'line'); ln.setAttribute('x1', String(PAD)); ln.setAttribute('x2', String(W - PAD)); ln.setAttribute('y1', ty.toFixed(1)); ln.setAttribute('y2', ty.toFixed(1)); ln.setAttribute('class', 'humidity-spark-thr'); svg.appendChild(ln); }
  const coords = pts.map((p) => `${toX(p.ts).toFixed(1)},${toY(p.h).toFixed(1)}`);
  const area = document.createElementNS(ns, 'polygon'); area.setAttribute('points', `${toX(pts[0].ts).toFixed(1)},${H - PAD} ${coords.join(' ')} ${toX(pts[pts.length - 1].ts).toFixed(1)},${H - PAD}`); area.setAttribute('class', 'humidity-spark-area'); svg.appendChild(area);
  const poly = document.createElementNS(ns, 'polyline'); poly.setAttribute('points', coords.join(' ')); poly.setAttribute('class', 'humidity-spark-line'); svg.appendChild(poly);
  const last = pts[pts.length - 1]; const dot = document.createElementNS(ns, 'circle'); dot.setAttribute('cx', toX(last.ts).toFixed(1)); dot.setAttribute('cy', toY(last.h).toFixed(1)); dot.setAttribute('r', '3.2'); dot.setAttribute('class', alertEnabled && last.h >= threshold ? 'humidity-spark-dot is-alert' : 'humidity-spark-dot'); svg.appendChild(dot);
  return svg;
}

function renderStatusCards(container, items) {
  const d = t(); container.replaceChildren(); const alertCfg = loadHumidityAlertConfig();
  let pairWrap = null;
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i]; const nextItem = items[i + 1];
    let target = container;
    if (item.id === 'bambu-a1' && nextItem?.id === 'bambulab-humidity') { pairWrap = document.createElement('div'); pairWrap.className = 'home-bambu-pair'; container.appendChild(pairWrap); target = pairWrap; }
    else if (item.id === 'bambulab-humidity' && pairWrap) { target = pairWrap; pairWrap = null; } else pairWrap = null;

    const card = document.createElement('article'); card.className = 'status-card';
    const head = document.createElement('div'); head.className = 'status-card-head';
    const title = document.createElement('div'); title.className = 'status-card-title';
    title.textContent = lang() === 'en' ? ({ 'bambu-a1': d.bambuName, 'bambulab-humidity': d.bambuHumidityName, 'garden-watch': d.gardenWatchName, 'zigbee-climate': d.zigbeeName, queki: d.quekiName, 'family-calendar': d.calName }[item.id] || item.name) : item.name;
    const [pc, pt] = adapterBadgeInfo(item);
    const pill = document.createElement('span'); pill.className = `state-pill ${pc}`; pill.textContent = pt;
    head.append(title, pill);
    const body = document.createElement('p'); body.className = 'status-card-body';
    body.textContent = item.id === 'bambu-a1' && item.adapterState === 'live' ? d.bambuLiveMsg : item.id === 'bambulab-humidity' && item.adapterState === 'live' ? d.bambuHumidityLiveMsg : (lang() === 'en' && item.id === 'garden-watch' ? d.gardenWatchMsg : item.message || '');
    card.append(head, body);

    if (item.id === 'bambulab-humidity') {
      const s = item.sensor || null; const hum = s && typeof s.humidityPercent === 'number' ? s.humidityPercent : null;
      if (hum !== null && alertCfg.enabled && hum >= alertCfg.threshold) {
        card.classList.add('humidity-card-alert');
        const ab = document.createElement('div'); ab.className = 'humidity-alert-banner'; ab.textContent = d.bambuHumidityAlertActive(hum, alertCfg.threshold); card.appendChild(ab);
      }
      if (s) {
        const g = document.createElement('div'); g.className = 'sub-metrics-grid';
        appendSubMetric(g, d.bambuHumidityTemp, typeof s.temperatureC === 'number' ? formatTemp(s.temperatureC) : '—');
        appendSubMetric(g, d.bambuHumidityHum, hum !== null ? formatPercent(hum, 0) : '—');
        if (s.observedAt) appendSubMetric(g, d.bambuHumidityObserved, `${formatApiClock(s.observedAt)} • ${formatRelativeTime(s.observedAt)}`);
        card.appendChild(g);
      }
      const hb = document.createElement('div'); hb.className = 'humidity-history-box';
      const hh = document.createElement('div'); hh.className = 'humidity-history-head';
      hh.innerHTML = `<span class="sub-metric-label">${d.bambuHumidityHistoryTitle}</span><span class="status-card-meta">${item.stats24h?.sampleCount ? d.bambuHumiditySamples(item.stats24h.sampleCount) : ''}</span>`;
      hb.appendChild(hh);
      const sp = buildHumiditySparklineSvg(item.history24h, alertCfg.threshold, alertCfg.enabled);
      if (sp) hb.appendChild(sp); else { const eh = document.createElement('div'); eh.className = 'humidity-history-empty'; eh.textContent = d.bambuHumidityHistoryEmpty; hb.appendChild(eh); }
      card.appendChild(hb);
      const cr = document.createElement('div'); cr.className = 'humidity-alert-controls';
      const cl = document.createElement('span'); cl.className = 'status-card-meta'; cl.textContent = d.bambuHumidityAlertLabel;
      const bs = document.createElement('div'); bs.className = 'humidity-alert-btns';
      const tb = document.createElement('button'); tb.type = 'button'; tb.className = `humidity-step-btn is-toggle${alertCfg.enabled ? ' is-on' : ''}`; tb.textContent = alertCfg.enabled ? d.bambuHumidityAlertOn : d.bambuHumidityAlertOff;
      tb.addEventListener('click', () => { saveHumidityAlertConfig({ ...alertCfg, enabled: !alertCfg.enabled }); renderStatusCards(container, items); });
      const mn = document.createElement('button'); mn.type = 'button'; mn.className = 'humidity-step-btn'; mn.textContent = '−';
      mn.addEventListener('click', () => { saveHumidityAlertConfig({ ...alertCfg, threshold: Math.max(20, alertCfg.threshold - 5) }); renderStatusCards(container, items); });
      const tv = document.createElement('span'); tv.className = 'humidity-thr-val'; tv.textContent = formatPercent(alertCfg.threshold, 0);
      const pl = document.createElement('button'); pl.type = 'button'; pl.className = 'humidity-step-btn'; pl.textContent = '+';
      pl.addEventListener('click', () => { saveHumidityAlertConfig({ ...alertCfg, threshold: Math.min(90, alertCfg.threshold + 5) }); renderStatusCards(container, items); });
      bs.append(tb, mn, tv, pl); cr.append(cl, bs); card.appendChild(cr);
    }

    if (item.id === 'bambu-a1' && item.telemetry) {
      const tel = item.telemetry;
      const bx = document.createElement('div'); bx.className = 'telemetry-inline';
      const pr = document.createElement('div'); pr.className = 'progress-row';
      pr.innerHTML = `<span class="progress-pct">${tel.progressPercent !== null ? formatPercent(tel.progressPercent, 0) : '—'}</span><span class="status-card-meta">${localizeBambuState(tel.canonicalState || tel.state, tel.stateLabel)} • ${d.bambuRemaining}: ${formatRemainingMinutes(tel.remainingMinutes)}</span>`;
      const tr = document.createElement('div'); tr.className = 'progress-track';
      const fl = document.createElement('div'); fl.className = 'progress-fill'; fl.style.width = `${tel.progressPercent ?? 0}%`; tr.appendChild(fl);
      const g = document.createElement('div'); g.className = 'sub-metrics-grid';
      appendSubMetric(g, d.bambuNozzle, tel.nozzleTemp !== null ? `${formatNumber(tel.nozzleTemp, 1)}°C` : '—');
      appendSubMetric(g, d.bambuBed, tel.bedTemp !== null ? `${formatNumber(tel.bedTemp, 1)}°C` : '—');
      if (tel.observedAt) appendSubMetric(g, d.bambuObserved, formatApiClock(tel.observedAt));
      bx.append(pr, tr, g); card.appendChild(bx);
    }

    const safePanel = safeExternalUrl(item.securePanelUrl);
    if (safePanel) {
      const a = document.createElement('a'); a.className = 'news-link'; a.style.alignSelf = 'flex-start'; a.href = safePanel; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = `${item.securePanelLabel || 'Secure Panel'} ↗`;
      card.appendChild(a);
    }
    target.appendChild(card);
  }
}

function getActiveIndoorReading() {
  return resolveIndoorReading(state.homePayload, {
    sensorId: prefs.weather?.indoorSensorId || DEFAULT_INDOOR_SENSOR_ID,
  });
}

function renderIndoorWeatherPanel() {
  if (!el.weatherWidgetBtn) return;
  const wp = prefs.weather || {};
  const showTemp = wp.showIndoorTemp !== false;
  const showHum = wp.showIndoorHumidity !== false;
  const anyIndoor = showTemp || showHum;
  const v = v4();
  const units = prefs.general?.units || 'metric';
  const curLang = lang();

  el.weatherWidgetBtn.classList.toggle('no-indoor', !anyIndoor);
  if (el.weatherOutdoorEyebrow) el.weatherOutdoorEyebrow.textContent = v.outdoorLabel;
  if (!anyIndoor) return;

  const reading = getActiveIndoorReading();
  if (el.indoorWidgetLabel) el.indoorWidgetLabel.textContent = getIndoorDisplayLabel(wp.indoorDisplayLabel, curLang);
  if (el.indoorStaleDot) {
    el.indoorStaleDot.hidden = !reading.isStale;
    el.indoorStaleDot.title = v.indoorStatusStale;
  }
  if (el.indoorTempValue) {
    el.indoorTempValue.hidden = !showTemp;
    el.indoorTempValue.textContent = reading.hasData
      ? formatIndoorTemp(reading.temperatureC, units, { decimals: 1, showUnit: false })
      : '—';
  }
  if (el.indoorHumRow) el.indoorHumRow.hidden = !showHum;
  if (el.indoorHumValue) {
    el.indoorHumValue.textContent = reading.hasData
      ? formatIndoorHumidity(reading.humidityPercent, curLang)
      : '—';
  }
  if (el.indoorHumWord) el.indoorHumWord.textContent = v.indoorHumidityWord;
}

function renderIndoorSheet() {
  if (!el.indoorSheet) return;
  const v = v4();
  const units = prefs.general?.units || 'metric';
  const curLang = lang();
  const wp = prefs.weather || {};
  const reading = getActiveIndoorReading();
  const label = getIndoorDisplayLabel(wp.indoorDisplayLabel, curLang);

  el.indoorSheetTitle.textContent = label === v.indoorLabel ? v.indoorSheetTitle : label;
  el.indoorSheetSub.textContent = reading.name || 'Indoor Sensor';

  const statusPill = el.indoorSheetStatus;
  statusPill.className = 'state-pill';
  if (reading.adapterState === 'pairing_required') {
    statusPill.classList.add('is-down');
    statusPill.textContent = v.indoorStatusPairing;
  } else if (reading.hasData && !reading.isStale && reading.adapterState === 'live') {
    statusPill.classList.add('is-up');
    statusPill.textContent = v.indoorStatusLive;
  } else if (reading.isStale) {
    statusPill.classList.add('is-pending');
    statusPill.textContent = v.indoorStatusStale;
  } else if (reading.online === false) {
    statusPill.classList.add('is-down');
    statusPill.textContent = v.indoorStatusOffline;
  } else {
    statusPill.classList.add('is-pending');
    statusPill.textContent = v.indoorStatusWaiting;
  }

  // Hero metric tiles (strictly real values; '—' if unavailable)
  el.indoorSheetHero.replaceChildren();
  const addTile = (lbl, val, sub = '', compact = false) => {
    const tile = document.createElement('div');
    tile.className = 'indoor-metric-tile';
    const lEl = document.createElement('div');
    lEl.className = 'indoor-metric-label';
    lEl.textContent = lbl;
    const vEl = document.createElement('div');
    vEl.className = `indoor-metric-val${compact ? ' is-compact' : ''}`;
    vEl.textContent = val;
    tile.append(lEl, vEl);
    if (sub) {
      const sEl = document.createElement('div');
      sEl.className = 'indoor-metric-sub';
      sEl.textContent = sub;
      tile.appendChild(sEl);
    }
    el.indoorSheetHero.appendChild(tile);
  };

  addTile(
    `${label} • ${curLang === 'tr' ? 'Sıcaklık' : 'Temperature'}`,
    formatIndoorTemp(reading.temperatureC, units, { decimals: 1, showUnit: true }),
    reading.stats24h.minTempC !== null && reading.stats24h.maxTempC !== null
      ? `${v.indoorMinLabel} ${formatIndoorTemp(reading.stats24h.minTempC, units, { decimals: 1 })} · ${v.indoorMaxLabel} ${formatIndoorTemp(reading.stats24h.maxTempC, units, { decimals: 1 })}`
      : ''
  );
  addTile(
    curLang === 'tr' ? 'Bağıl Nem' : 'Relative Humidity',
    formatIndoorHumidity(reading.humidityPercent, curLang),
    reading.stats24h.minHumidity !== null && reading.stats24h.maxHumidity !== null
      ? `${v.indoorMinLabel} ${formatIndoorHumidity(reading.stats24h.minHumidity, curLang)} · ${v.indoorMaxLabel} ${formatIndoorHumidity(reading.stats24h.maxHumidity, curLang)}`
      : ''
  );
  addTile(
    v.indoorLastReading,
    reading.observedAt ? formatApiClock(reading.observedAt) : '—',
    reading.observedAt ? formatRelativeTime(reading.observedAt) : '',
    true
  );
  const batText = reading.batteryPercent !== null
    ? `${reading.batteryPercent}%`
    : (reading.batteryState || v.indoorBatteryUnknown);
  addTile(
    v.indoorBatteryLabel,
    batText,
    `${v.indoorConnectivityLabel}: ${statusPill.textContent}`,
    true
  );

  // 24h real Temperature graph
  el.indoorTempGraphTitle.textContent = v.indoorTemp24h;
  el.indoorTempMinmax.textContent = reading.stats24h.minTempC !== null && reading.stats24h.maxTempC !== null
    ? `${formatIndoorTemp(reading.stats24h.minTempC, units, { decimals: 1, showUnit: true })} – ${formatIndoorTemp(reading.stats24h.maxTempC, units, { decimals: 1, showUnit: true })}`
    : '—';
  const tempSvg = buildIndoorGraphSvg(reading.history24h, {
    key: 'temperatureC',
    units,
    stroke: '#f59e0b',
    fillId: 'indoor-temp-grad',
  });
  if (tempSvg) {
    el.indoorTempGraph.innerHTML = tempSvg;
  } else {
    el.indoorTempGraph.replaceChildren();
    const empty = document.createElement('span');
    empty.className = 'indoor-graph-empty';
    empty.textContent = v.indoorGraphPending;
    el.indoorTempGraph.appendChild(empty);
  }

  // 24h real Humidity graph
  el.indoorHumGraphTitle.textContent = v.indoorHum24h;
  el.indoorHumMinmax.textContent = reading.stats24h.minHumidity !== null && reading.stats24h.maxHumidity !== null
    ? `${formatIndoorHumidity(reading.stats24h.minHumidity, curLang)} – ${formatIndoorHumidity(reading.stats24h.maxHumidity, curLang)}`
    : '—';
  const humSvg = buildIndoorGraphSvg(reading.history24h, {
    key: 'humidityPercent',
    units,
    stroke: '#38bdf8',
    fillId: 'indoor-hum-grad',
  });
  if (humSvg) {
    el.indoorHumGraph.innerHTML = humSvg;
  } else {
    el.indoorHumGraph.replaceChildren();
    const empty = document.createElement('span');
    empty.className = 'indoor-graph-empty';
    empty.textContent = v.indoorGraphPending;
    el.indoorHumGraph.appendChild(empty);
  }

  const count = reading.stats24h.sampleCount || reading.history24h.length || 0;
  el.indoorSheetMeta.textContent = `${reading.name} • Smart Life / Tuya (read-only) • ${v.indoorSamplesUnit(count)}`;
}

function renderLiteraryEnvBar() {
  if (!el.litEnvStrip) return;
  const lc = prefs.literaryClock || {};
  const wp = prefs.weather || {};
  if (lc.showEnvIndicator === false) {
    el.litEnvStrip.hidden = true;
    return;
  }
  const summary = formatLiteraryEnvSummary({
    outdoorTempC: state.lastWeatherPayload?.data?.weather?.temperatureC ?? null,
    indoorReading: getActiveIndoorReading(),
    units: prefs.general?.units || 'metric',
    lang: lang(),
    indoorLabel: wp.indoorDisplayLabel || '',
    showIndoorTemp: wp.showIndoorTemp !== false,
    showIndoorHumidity: wp.showIndoorHumidity !== false,
  });
  el.litEnvStrip.textContent = summary;
  el.litEnvStrip.hidden = !summary;
}

async function pollHomeDevices() {
  try {
    const res = await fetch('/api/home', { cache: 'no-store' });
    if (!res.ok) throw new Error();
    state.homePayload = await res.json();
    el.homeUpdated.textContent = formatApiClock(state.homePayload.checkedAt);
    renderStatusCards(el.homeList, state.homePayload.devices || []);
    renderIndoorWeatherPanel();
    renderLiteraryEnvBar();
    if (state.openSheet === 'indoor') renderIndoorSheet();
    if (state.openSheet === 'settings' && state.settingsCat === 'weather') renderSettingsApp();
    renderExtraWidgets();
  } catch {
    el.homeUpdated.textContent = t().errorLabel;
    renderIndoorWeatherPanel();
  }
}

async function pollFamily() {
  try {
    const res = await fetch('/api/family', { cache: 'no-store' });
    if (!res.ok) throw new Error();
    state.familyPayload = await res.json();
    el.familyUpdated.textContent = formatApiClock(state.familyPayload.checkedAt);
    el.familyPrivacy.hidden = !state.familyPayload.privacyNote;
    el.familyPrivacy.textContent = t().privacyNote;
    renderStatusCards(el.familyList, state.familyPayload.items || []);
  } catch { el.familyUpdated.textContent = t().errorLabel; }
}

function renderDiscover(payload) {
  if (payload) state.discoverPayload = payload;
  const active = payload || state.discoverPayload; if (!active) return;
  const d = t(); el.discoverInvention.replaceChildren();
  if (active.invention) {
    el.discoverInvention.innerHTML = `<div class="spotlight-head"><span class="fact-pill">${d.inventionOfDay}</span><span class="feed-meta">${active.invention.category || ''}</span></div><h3 class="spotlight-title">${active.invention.name}</h3><div class="spotlight-meta">${active.invention.inventor} • ${active.invention.year}</div><p class="spotlight-body">${active.invention.summary}</p>`;
  }
  const facts = active.facts?.length ? active.facts : state.facts;
  if (facts.length > 0) el.discoverFactText.textContent = facts[state.discoverFactIdx % facts.length].text || '';
  el.discoverHistoryList.replaceChildren();
  const events = active.onThisDay || [];
  if (events.length === 0) { const e = document.createElement('div'); e.className = 'feed-empty'; e.textContent = d.onThisDayEmpty; el.discoverHistoryList.appendChild(e); }
  else for (const ev of events) el.discoverHistoryList.appendChild(buildCompactRow({ source: active.onThisDaySource || 'Wikipedia', title: `${ev.year ? `${ev.year} — ` : ''}${ev.text}`, description: ev.title || '', url: ev.url }));
  el.discoverUpdated.textContent = active.dateLabel || formatApiClock(active.fetchedAt);
}
async function pollDiscover(force = false) {
  try { const res = await fetch(`/api/discover?lang=${lang()}${force ? '&refresh=1' : ''}`, { cache: 'no-store' }); if (!res.ok) throw new Error(); state.lastFetched.discover = Date.now(); renderDiscover(await res.json()); }
  catch { el.discoverUpdated.textContent = t().offlineLabel; }
}

function renderSystem(payload, networkError = false) {
  if (payload) state.systemPayload = payload;
  const active = payload || state.systemPayload;
  el.systemOverview.replaceChildren(); el.systemServices.replaceChildren(); el.systemPihole.replaceChildren();
  const d = t(); if (!active || networkError) { el.systemUpdated.textContent = d.offlineLabel; return; }
  const srv = active.server || {};
  const maxTemp = Array.isArray(srv.temperatures) && srv.temperatures.length > 0 ? Math.max(...srv.temperatures.map((x) => x.celsius)) : null;
  const rootDisk = Array.isArray(srv.disks) ? srv.disks.find((dk) => dk.path === '/') || srv.disks[0] : null;
  for (const m of [
    { label: d.homeServerLabel, val: srv.cpuPercent !== null ? formatPercent(srv.cpuPercent, 1) : '—', sub: `${srv.hostname || 'server'} • CPU` },
    { label: d.memoryLabel, val: srv.memory?.percent != null ? formatPercent(srv.memory.percent, 1) : '—', sub: `${formatBytesGb(srv.memory?.used)} / ${formatBytesGb(srv.memory?.total)}` },
    { label: d.diskLabel, val: rootDisk ? formatPercent(rootDisk.percent, 1) : '—', sub: rootDisk ? `${formatBytesGb(rootDisk.available)} ${d.diskFreeLabel}` : '—' },
    { label: d.internetLabel, val: active.internet?.online ? `${active.internet.latencyMs ?? '—'} ms` : d.internetDown, sub: active.internet?.online ? d.internetOpen : d.internetDown },
    { label: d.uptimeLabel, val: formatUptime(srv.uptimeSeconds), sub: `${d.loadLabel}: ${(srv.load || []).join(' / ') || '—'}` },
    { label: d.tempLabel, val: maxTemp !== null ? formatTemp(maxTemp) : '—', sub: srv.source || '—' },
  ]) {
    const c = document.createElement('div'); c.className = 'market-card';
    c.innerHTML = `<div class="metric-label">${m.label}</div><div class="market-price">${m.val}</div><div class="market-foot">${m.sub}</div>`;
    el.systemOverview.appendChild(c);
  }
  for (const s of active.services || []) {
    const ok = s.state === 'up' || s.state === 'redirect';
    const ch = document.createElement('div'); ch.className = 'service-chip';
    ch.innerHTML = `<span>${s.id}</span><span class="state-pill ${ok ? 'is-up' : s.state === 'auth' ? 'is-auth' : 'is-down'}">${ok ? `${s.ms ?? 0}ms` : s.state}</span>`;
    el.systemServices.appendChild(ch);
  }
  const ph = active.pihole || {};
  el.systemPihole.innerHTML = `<div class="status-card-head"><div class="info-card-title">${d.piholeTitle}</div><span class="state-pill ${ph.summary ? 'is-up' : 'is-ready'}">${ph.summary ? d.badgeLiveSummary : d.badgeReady}</span></div><div class="info-card-body">${ph.installed ? `${d.statusLabel}: ${ph.running ? d.runningPort53 : d.stopped}. ${ph.summary ? d.piholeSummaryNote : d.piholeWaitingNote}` : d.piholeMissingNote}</div>`;
  el.tileSubSystem.textContent = `CPU ${srv.cpuPercent !== null ? formatPercent(srv.cpuPercent, 0) : '—'} • ${active.internet?.online ? d.onlineLabel : d.offlineLabel}`;
  el.systemUpdated.textContent = formatApiClock(active.checkedAt);
  renderExtraWidgets();
}
async function pollSystem(force = false) {
  try { const res = await fetch(force ? '/api/system?refresh=1' : '/api/system', { cache: 'no-store' }); if (!res.ok) throw new Error(); state.lastFetched.system = Date.now(); renderSystem(await res.json(), false); }
  catch { renderSystem(null, true); }
}

/* ── Cinematic Media & Facts ── */
let preloadImgRef = null;
function preloadImage(url) {
  return new Promise((resolve, reject) => {
    const img = preloadImgRef || new Image(); preloadImgRef = img; img.decoding = 'async';
    img.onload = () => { if (typeof img.decode === 'function') img.decode().catch(() => {}).finally(() => resolve(url)); else resolve(url); };
    img.onerror = () => reject(new Error('load')); img.src = url;
  });
}
async function crossfadeCardLayer(url, sourceLabel = '') {
  if (!el.cardSceneA || !el.cardSceneB || !url) return;
  try { await preloadImage(url); } catch { return; }
  const nextCard = state.activeCardLayer === 'a' ? el.cardSceneB : el.cardSceneA;
  const prevCard = state.activeCardLayer === 'a' ? el.cardSceneA : el.cardSceneB;
  nextCard.style.backgroundImage = `url("${url}")`;
  nextCard.classList.remove('is-visible'); void nextCard.offsetWidth; nextCard.classList.add('is-visible'); prevCard.classList.remove('is-visible');
  state.activeCardLayer = state.activeCardLayer === 'a' ? 'b' : 'a';
  if (sourceLabel && el.homePhotoCredit) el.homePhotoCredit.textContent = sourceLabel;
}

async function applyCardArtwork(step = 0) {
  if (!isFuturisticArtActive()) return;
  const pool = getActiveArtPool();
  if (!pool.length) return;
  state.artIndex = ((state.artIndex + step) % pool.length + pool.length) % pool.length;
  const item = pool[state.artIndex];
  await crossfadeCardLayer(item.proxyUrl, item.source || 'NimbusOS Studio');
}

async function advanceScene(attempts = 0, step = 1) {
  if (isFuturisticArtActive()) {
    await applyCardArtwork(step);
    return;
  }
  if (state.scenes.length === 0) { state.currentPhotoCredit = navigator.onLine ? t().sceneUnavailable : t().sceneOffline; return; }
  if (attempts >= Math.min(state.scenes.length, 5)) return;
  const n = state.scenes.length;
  state.sceneIndex = ((state.sceneIndex + step) % n + n) % n;
  const item = state.scenes[state.sceneIndex];
  try { await preloadImage(item.proxyUrl); } catch { advanceScene(attempts + 1, step >= 0 ? 1 : -1); return; }
  const next = state.activeSceneLayer === 'a' ? el.sceneB : el.sceneA;
  const prev = state.activeSceneLayer === 'a' ? el.sceneA : el.sceneB;
  next.style.backgroundImage = `url("${item.proxyUrl}")`;
  next.classList.remove('is-visible'); void next.offsetWidth; next.classList.add('is-visible'); prev.classList.remove('is-visible');
  state.activeSceneLayer = state.activeSceneLayer === 'a' ? 'b' : 'a';
  await crossfadeCardLayer(item.proxyUrl, item.source || '');
  state.currentSceneCategory = item.category || null;
  state.currentPhotoCredit = `${item.title} — ${item.source}`;
  if (el.homePhotoCredit) el.homePhotoCredit.textContent = item.source || '';
}
async function loadMedia() {
  try {
    const res = await fetch('/api/media', { cache: 'no-store' }); if (!res.ok) throw new Error();
    const payload = await res.json();
    if (payload.items?.length > 0) {
      state.scenes = payload.items;
      if (!isFuturisticArtActive()) await advanceScene();
      if (!state.sceneTimer) state.sceneTimer = setInterval(() => { if (!document.hidden && !state.isSleeping) advanceScene(); }, SCENE_INTERVAL_MS);
    }
  } catch {}
}

function buildQuekiTabletUrl(base) {
  const safe = safeExternalUrl(base);
  const resolved = safe && safe.startsWith('https://') ? safe : 'https://queki.app/tablet';
  return resolved;
}
async function loadQuekiShortcut() {
  const set = (h) => { if (el.homeQuekiShortcut) el.homeQuekiShortcut.href = h; if (el.familyQuekiHero) el.familyQuekiHero.href = h; };
  set(buildQuekiTabletUrl('https://queki.app/tablet'));
  try { const r = await fetch('/api/health', { cache: 'no-store' }); const d = await r.json(); if (d?.quekiTabletUrl?.startsWith('https://')) set(buildQuekiTabletUrl(d.quekiTabletUrl)); } catch {}
}

function applyHomeLiteraryNow(now = new Date()) {
  if (!el.homeLitQuote || !el.homeLitText || !el.homeLitAttr) return;
  if (prefs.homeScreen?.showFacts === false) {
    el.homeLitQuote.hidden = true;
    return;
  }
  el.homeLitQuote.hidden = false;
  if (!state.litDb) return;

  const zone = tz();
  const parts = formatLocalTimeParts(now, zone);
  const dayIdx = dayOfYearIndex(now, zone);
  const curLang = lang();
  const sel = selectHomeQuoteForMinute(state.litDb, parts.timeKey, {
    lang: curLang,
    dayIndex: dayIdx,
  });

  const vw = window.innerWidth || 1024;
  const vh = window.innerHeight || 600;
  const fontPx = computeHomeQuoteFontPx({ charCount: sel.text.length, viewportWidth: vw, viewportHeight: vh });
  el.homeLitText.style.fontSize = `${fontPx}px`;

  // Safely highlight exact time expression (wrap genuine quotes in typographic quotes)
  el.homeLitText.replaceChildren();
  if (!sel.isFallback) el.homeLitText.appendChild(document.createTextNode('“'));
  const segs = splitQuoteByTimeExpression(sel.text, sel.timeExpression, sel.lang);
  for (const seg of segs) {
    if (seg.match) {
      const strong = document.createElement('strong');
      strong.className = 'lit-time-mark';
      strong.textContent = seg.text;
      el.homeLitText.appendChild(strong);
    } else {
      el.homeLitText.appendChild(document.createTextNode(seg.text));
    }
  }
  if (!sel.isFallback) el.homeLitText.appendChild(document.createTextNode('”'));

  if (sel.isFallback || (!sel.author && !sel.book)) {
    el.homeLitAttr.textContent = '';
    el.homeLitAttr.hidden = true;
  } else {
    const bookTitle = sel.lang === 'tr' && sel.bookTr ? sel.bookTr : sel.book;
    el.homeLitAttr.textContent = bookTitle ? `— ${sel.author}, ${bookTitle}` : `— ${sel.author}`;
    el.homeLitAttr.hidden = false;
  }

  state.homeLitMinuteKey = parts.timeKey;
}

function renderHomeLiteraryQuote({ animate = false } = {}) {
  if (!el.homeLitQuote) return;
  clearTimeout(state.homeLitFadeTimer);
  const shouldFade = animate && !reducedMotionQuery?.matches && state.activeTab === 'home';
  if (!shouldFade) {
    el.homeLitQuote.classList.remove('is-fading');
    applyHomeLiteraryNow(new Date());
    return;
  }
  // Gentle ~1.5s crossfade (750ms out + 750ms in)
  el.homeLitQuote.classList.add('is-fading');
  state.homeLitFadeTimer = setTimeout(() => {
    applyHomeLiteraryNow(new Date());
    el.homeLitQuote.classList.remove('is-fading');
  }, 750);
}

/* ── Literary Clock / Edebiyat Saati ── */
async function ensureLiteraryDb() {
  if (state.litDb || state.litLoading) return state.litDb;
  state.litLoading = true;
  if (state.activeTab === 'literary' && el.litQuotePrimary && !el.litQuotePrimary.textContent) {
    el.litQuotePrimary.textContent = v4().litLoading;
  }
  try {
    const db = await loadLiteraryDatabase();
    if (db && db.minutes) {
      state.litDb = db;
    }
  } finally {
    state.litLoading = false;
  }
  renderHomeLiteraryQuote({ animate: false });
  if (state.activeTab === 'literary') {
    renderLiteraryClock({ animate: false });
  }
  if (state.openSheet === 'settings' && state.settingsCat === 'literaryClock') {
    renderSettingsApp();
  }
  return state.litDb;
}

function getEffectiveLiteraryTheme() {
  const lc = prefs.literaryClock || {};
  const isNight = document.body.classList.contains('night-mode');
  const appEffective = resolveEffectiveAppearance({
    appearance: prefs.appearance.mode,
    activeTab: 'home',
    activeApp: 'launcher',
    isNight,
  });
  return resolveEffectiveClockTheme(lc.theme || 'follow', appEffective, isNight);
}

function applyLiteraryThemeAndChrome() {
  if (!el.viewLiterary) return;
  const lc = prefs.literaryClock || {};
  const theme = getEffectiveLiteraryTheme();
  el.viewLiterary.dataset.litTheme = theme;
  const isLitActive = state.activeTab === 'literary';
  const hideNav = isLitActive && (state.litIsScreensaver || lc.showNav === false);
  const isLight = isLitActive && (theme === 'paper' || theme === 'library');
  document.body.classList.toggle('is-literary-tab', isLitActive);
  document.body.classList.toggle('lit-hide-nav', hideNav);
  document.body.classList.toggle('lit-light-surface', isLight);

  if (el.litControls) el.litControls.hidden = state.litIsScreensaver;
  if (el.litBackBtn) el.litBackBtn.hidden = state.litIsScreensaver;
  if (el.litBackLabel) {
    const d = t();
    el.litBackLabel.textContent = state.literaryReturnTab === 'more' ? d.tabMore : d.tabHome;
  }
  if (el.litSaverHint) {
    el.litSaverHint.hidden = !state.litIsScreensaver;
    el.litSaverHint.textContent = v4().litScreensaverHint;
  }
  if (isLitActive) {
    const themeColor = theme === 'paper' ? '#f6f1e6' : theme === 'library' ? '#efe6d2' : theme === 'night' ? '#0b0a09' : '#0b1424';
    el.themeColorMeta?.setAttribute('content', themeColor);
  }
}

function renderHighlightedQuote(targetEl, text, expr, locale) {
  if (!targetEl) return;
  targetEl.replaceChildren();
  const segs = splitQuoteByTimeExpression(text, expr, locale);
  for (const seg of segs) {
    if (seg.match) {
      const strong = document.createElement('strong');
      strong.className = 'lit-time-mark';
      strong.textContent = seg.text;
      targetEl.appendChild(strong);
    } else {
      targetEl.appendChild(document.createTextNode(seg.text));
    }
  }
}

function literaryThemeLabel(themeKey, v) {
  const map = {
    follow: v.litThemeFollow,
    glass: v.litThemeGlass,
    paper: v.litThemePaper,
    night: v.litThemeNight,
    library: v.litThemeLibrary,
  };
  return map[themeKey] || themeKey;
}

function literaryLangLabel(mode, v) {
  const map = {
    en: 'EN',
    tr: 'TR',
    bilingual: 'EN + TR',
    alternate: v.litLangAlternate,
  };
  return map[mode] || 'EN + TR';
}

function applyLiteraryContentNow(now = new Date()) {
  if (!el.viewLiterary) return;
  const lc = prefs.literaryClock || {};
  const v = v4();
  const zone = tz();
  const parts = formatLocalTimeParts(now, zone);
  const dayIdx = dayOfYearIndex(now, zone);

  const showDate = lc.showDate !== false;
  const showClock = lc.showClock !== false;
  if (el.litDate) {
    const rawDate = fmt.date.format(now);
    el.litDate.textContent = rawDate.charAt(0).toLocaleUpperCase(fmt.loc) + rawDate.slice(1);
    el.litDate.hidden = !showDate;
  }
  if (el.litClock) {
    el.litClock.textContent = parts.timeKey;
    el.litClock.hidden = !showClock;
  }
  if (el.litMetaSep) el.litMetaSep.hidden = !(showDate && showClock);

  if (el.litNextLabel) el.litNextLabel.textContent = v.litNextQuoteBtn;
  if (el.litThemeLabel) el.litThemeLabel.textContent = literaryThemeLabel(lc.theme || 'follow', v);
  if (el.litLangLabel) el.litLangLabel.textContent = literaryLangLabel(lc.langMode || 'bilingual', v);

  applyLiteraryThemeAndChrome();

  if (!state.litDb) {
    if (el.litQuotePrimary) el.litQuotePrimary.textContent = state.litLoading ? v.litLoading : v.litLoadError;
    if (el.litQuoteSecondary) el.litQuoteSecondary.hidden = true;
    if (el.litBilingualDivider) el.litBilingualDivider.hidden = true;
    if (el.litTranslationNote) el.litTranslationNote.hidden = true;
    if (el.litFallbackBar) el.litFallbackBar.hidden = true;
    if (el.litBook) el.litBook.textContent = '';
    if (el.litAuthor) el.litAuthor.textContent = '';
    if (el.litYear) el.litYear.hidden = true;
    return;
  }

  const effectiveLang = resolveEffectiveClockLang(lc.langMode || 'bilingual', parts.minute);
  const selection = selectQuoteForMinute(state.litDb, parts.timeKey, {
    dayIndex: dayIdx,
    offset: state.litQuoteOffset,
    preferLang: effectiveLang === 'en' ? 'en' : 'tr',
  });
  const q = selection.quote;

  if (!q) {
    if (el.litQuotePrimary) el.litQuotePrimary.textContent = parts.timeKey;
    return;
  }

  if (el.litFallbackBar) {
    el.litFallbackBar.hidden = !selection.isFallback;
    if (selection.isFallback) {
      if (el.litFallbackTime) el.litFallbackTime.textContent = parts.timeKey;
      if (el.litFallbackNote) el.litFallbackNote.textContent = v.litFallbackNote(parts.timeKey);
    }
  }

  const hasTr = Boolean(q.quote_tr);
  const showBilingual = effectiveLang === 'bilingual' && hasTr;
  const showTrOnly = effectiveLang === 'tr' && hasTr;
  const showUntranslatedNote = (effectiveLang === 'bilingual' || effectiveLang === 'tr') && !hasTr;

  const vw = window.innerWidth || 1024;
  const vh = window.innerHeight || 600;
  const combinedChars = showBilingual ? (q.quote_en.length + q.quote_tr.length) : (showTrOnly ? q.quote_tr.length : q.quote_en.length);
  const fontPx = computeQuoteFontPx({
    charCount: combinedChars,
    isBilingual: showBilingual,
    viewportWidth: vw,
    viewportHeight: vh,
  });

  if (showTrOnly) {
    el.litQuotePrimary.style.fontSize = `${fontPx}px`;
    renderHighlightedQuote(el.litQuotePrimary, q.quote_tr, selection.isFallback ? '' : q.time_expression_tr, 'tr');
    el.litBilingualDivider.hidden = true;
    el.litQuoteSecondary.hidden = true;
  } else if (showBilingual) {
    el.litQuotePrimary.style.fontSize = `${fontPx}px`;
    renderHighlightedQuote(el.litQuotePrimary, q.quote_en, selection.isFallback ? '' : q.time_expression_en, 'en');
    el.litBilingualDivider.hidden = false;
    if (el.litLangTag) {
      el.litLangTag.textContent = q.translation_type === 'original_turkish' ? v.litDividerOriginalTr : v.litDividerTranslated;
    }
    el.litQuoteSecondary.hidden = false;
    el.litQuoteSecondary.style.fontSize = `${Math.max(12.5, Math.round(fontPx * 0.88 * 10) / 10)}px`;
    renderHighlightedQuote(el.litQuoteSecondary, q.quote_tr, selection.isFallback ? '' : q.time_expression_tr, 'tr');
  } else {
    el.litQuotePrimary.style.fontSize = `${fontPx}px`;
    renderHighlightedQuote(el.litQuotePrimary, q.quote_en, selection.isFallback ? '' : q.time_expression_en, 'en');
    el.litBilingualDivider.hidden = true;
    el.litQuoteSecondary.hidden = true;
  }

  if (el.litTranslationNote) {
    const isTranslatedTr = q.translation_type && q.translation_type !== 'original_turkish';
    if (showUntranslatedNote) {
      el.litTranslationNote.textContent = v.litUntranslatedNote;
      el.litTranslationNote.hidden = false;
    } else if (showTrOnly && isTranslatedTr) {
      el.litTranslationNote.textContent = v.litTranslatedBadge;
      el.litTranslationNote.hidden = false;
    } else {
      el.litTranslationNote.hidden = true;
    }
  }

  // Always preserve original book title; append curated book_tr alongside when distinct
  const displayBook = q.book_tr && q.book_tr !== q.book_en
    ? `${q.book_en} / ${q.book_tr}`
    : (q.book_en || '');
  if (el.litBook) el.litBook.textContent = displayBook;
  if (el.litAuthor) el.litAuthor.textContent = q.author || '';
  if (el.litYear) {
    if (q.year !== null && q.year !== undefined) {
      el.litYear.textContent = String(q.year);
      el.litYear.hidden = false;
    } else {
      el.litYear.textContent = '';
      el.litYear.hidden = true;
    }
  }

  state.litLastMinuteKey = parts.timeKey;
  renderLiteraryEnvBar();
}

function renderLiteraryClock({ animate = false } = {}) {
  if (!el.viewLiterary) return;
  const now = new Date();
  const shouldAnimate = animate && !reducedMotionQuery?.matches;
  clearTimeout(state.litSwapTimer);
  if (!shouldAnimate) {
    el.litContent?.classList.remove('is-swapping');
    el.litAttribution?.classList.remove('is-swapping');
    applyLiteraryContentNow(now);
    return;
  }
  el.litContent?.classList.add('is-swapping');
  el.litAttribution?.classList.add('is-swapping');
  state.litSwapTimer = setTimeout(() => {
    applyLiteraryContentNow(new Date());
    el.litContent?.classList.remove('is-swapping');
    el.litAttribution?.classList.remove('is-swapping');
  }, 360);
}

function scheduleNextLiteraryMinute() {
  clearTimeout(state.litMinuteTimer);
  if (state.activeTab !== 'literary') return;
  const delay = msUntilNextMinute(new Date());
  state.litMinuteTimer = setTimeout(() => {
    if (state.activeTab !== 'literary') return;
    state.litQuoteOffset = 0;
    renderLiteraryClock({ animate: true });
    scheduleNextLiteraryMinute();
  }, delay);
}

function openStandaloneLiterary(fromTab = 'home', { isScreensaver = false } = {}) {
  state.literaryReturnTab = fromTab === 'more' ? 'more' : 'home';
  state.litIsScreensaver = Boolean(isScreensaver);
  setActiveTab('literary', { animate: true });
}

function closeStandaloneLiterary() {
  state.litIsScreensaver = false;
  const target = state.literaryReturnTab === 'more' ? 'more' : 'home';
  setActiveTab(target, { animate: true });
}

function enterLiteraryScreensaver() {
  if (state.activeTab === 'literary') return;
  state.preScreensaverTab = state.activeTab;
  openStandaloneLiterary(state.activeTab, { isScreensaver: true });
}

function exitLiteraryScreensaver() {
  if (!state.litIsScreensaver) return;
  state.litIsScreensaver = false;
  const target = state.preScreensaverTab && state.preScreensaverTab !== 'literary' ? state.preScreensaverTab : 'home';
  setActiveTab(target, { animate: true });
}

/* ── Tabs & Transitions ── */
const TAB_ORDER = { home: 0, news: 1, markets: 2, more: 3 };
const reducedMotionQuery = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
function positionTabIndicator(animate = false) {
  const activeKey = state.activeTab === 'literary' ? state.literaryReturnTab : state.activeTab;
  const btn = el.tabButtons.find((b) => b.dataset.tab === activeKey);
  if (!el.tabbarIndicator || !btn || btn.offsetWidth <= 0) return;
  el.tabbarIndicator.classList.toggle('is-animating', animate && !reducedMotionQuery?.matches);
  el.tabbarIndicator.style.width = `${btn.offsetWidth}px`;
  el.tabbarIndicator.style.transform = `translate3d(${btn.offsetLeft}px, 0, 0)`;
}
function playViewTransition(node, cls) {
  if (!node || reducedMotionQuery?.matches) return;
  node.classList.remove('anim-from-right', 'anim-from-left', 'anim-push-in', 'anim-pop-back');
  void node.offsetWidth; node.classList.add(cls);
  setTimeout(() => node.classList.remove(cls), 420);
}
function syncViewportHeight() {
  const vh = window.visualViewport?.height || window.innerHeight;
  if (vh > 200) document.documentElement.style.setProperty('--app-vh', `${Math.round(vh)}px`);
  positionTabIndicator(false);
  renderExtraWidgets();
  if (state.activeTab === 'literary') applyLiteraryContentNow(new Date());
  else renderHomeLiteraryQuote({ animate: false });
}

let lastNewsScrollY = 0;
let newsHeaderToggleLockUntil = 0;
function resetNewsHeaderVisibility() {
  lastNewsScrollY = 0;
  newsHeaderToggleLockUntil = 0;
  el.viewNews?.classList.remove('is-header-hidden');
  if (el.newsScroll) el.newsScroll.scrollTop = 0;
}

function setActiveTab(tab, { animate = false } = {}) {
  if (tab === 'world' || tab === 'tech') {
    prefs.news = { ...(prefs.news || {}), section: tab };
    persistPrefs();
    syncNewsControlsUi();
    tab = 'news';
  }
  if (!['home', 'news', 'markets', 'literary', 'more'].includes(tab)) return;
  if (tab !== 'literary') state.litIsScreensaver = false;
  exitAmbient(); closeSleepPopover();
  const prev = state.activeTab; state.activeTab = tab;
  const views = { home: el.viewHome, news: el.viewNews, markets: el.viewMarkets, literary: el.viewLiterary, more: el.viewMore };
  for (const [k, v] of Object.entries(views)) if (v) v.hidden = k !== tab;
  document.body.classList.toggle('is-feed-tab', tab !== 'home' && tab !== 'literary');
  document.body.classList.toggle('is-literary-tab', tab === 'literary');
  if (tab !== 'literary') {
    document.body.classList.remove('lit-hide-nav', 'lit-light-surface');
    clearTimeout(state.litMinuteTimer);
  }
  const activeDockKey = tab === 'literary' ? state.literaryReturnTab : tab;
  for (const b of el.tabButtons) { const act = b.dataset.tab === activeDockKey; b.classList.toggle('is-active', act); b.setAttribute('aria-selected', act ? 'true' : 'false'); }
  positionTabIndicator(animate && tab !== prev && tab !== 'literary'); applyAppearance();
  evaluateSleepMode(new Date());
  if (animate && tab !== prev && tab !== 'literary' && prev !== 'literary') {
    playViewTransition(views[tab], (TAB_ORDER[tab] ?? 0) > (TAB_ORDER[prev] ?? 0) ? 'anim-from-right' : 'anim-from-left');
  }
  const now = Date.now();
  if (tab === 'news') {
    resetNewsHeaderVisibility();
    syncNewsControlsUi();
    if (!state.worldPayload || !state.techPayload || now - Math.min(state.lastFetched.world || 0, state.lastFetched.tech || 0) > NEWS_POLL_MS) {
      void pollAllNews(false);
    } else {
      renderUnifiedNews(false);
    }
  }
  if (tab === 'markets' && (!state.marketsPayload || now - state.lastFetched.markets > MARKETS_POLL_MS)) void pollMarkets(false);
  if (tab === 'literary') {
    void ensureLiteraryDb();
    applyLiteraryThemeAndChrome();
    renderLiteraryClock({ animate: false });
    scheduleNextLiteraryMinute();
  }
  if (tab === 'more') { showSubApp('launcher'); if (!state.systemPayload || now - state.lastFetched.system > SYSTEM_POLL_MS) void pollSystem(false); }
}

function showSubApp(appId, { animate = false, direction = 'forward' } = {}) {
  if (appId === 'literary') {
    openStandaloneLiterary('more');
    return;
  }
  if (!el.subPanes[appId]) return;
  const prev = state.activeApp; state.activeApp = appId;
  for (const [k, p] of Object.entries(el.subPanes)) p.hidden = k !== appId;
  applyAppearance();
  if (animate && appId !== prev) playViewTransition(el.subPanes[appId], direction === 'back' ? 'anim-pop-back' : 'anim-push-in');
  const now = Date.now();
  if (appId === 'nottingham' && (!state.nottPayload || now - state.lastFetched.nottingham > NOTTINGHAM_POLL_MS)) void pollNottingham(false);
  if (appId === 'liveworld' && (!state.liveWorldPayload || now - state.lastFetched.liveworld > LIVE_WORLD_POLL_MS)) void pollLiveWorld(false);
  if (appId === 'home') void pollHomeDevices();
  if (appId === 'family') void pollFamily();
  if (appId === 'discover' && (!state.discoverPayload || now - state.lastFetched.discover > DISCOVER_POLL_MS)) void pollDiscover(false);
  if (appId === 'system' && (!state.systemPayload || now - state.lastFetched.system > SYSTEM_POLL_MS)) void pollSystem(false);
}

/* ── Event Binding ── */
function bindEvents() {
  let swallowNextClick = false;
  el.stage.addEventListener('pointerdown', (e) => {
    if (state.litIsScreensaver) { swallowNextClick = true; exitLiteraryScreensaver(); e.preventDefault(); e.stopPropagation(); return; }
    if (state.isAmbient) { swallowNextClick = true; exitAmbient(); e.preventDefault(); e.stopPropagation(); return; }
    recordInteraction(e);
  }, { capture: true });
  el.stage.addEventListener('click', (e) => {
    if (swallowNextClick) { swallowNextClick = false; e.preventDefault(); e.stopPropagation(); }
  }, { capture: true });
  for (const ev of ['wheel', 'touchmove', 'keydown', 'scroll']) document.addEventListener(ev, recordInteraction, { passive: true, capture: true });

  // Long press on empty home canvas opens Widget Editor
  let pressTimer = null;
  el.homeCanvas?.addEventListener('pointerdown', () => { pressTimer = setTimeout(() => openSheet('widgets'), 700); });
  el.homeCanvas?.addEventListener('pointerup', () => clearTimeout(pressTimer));
  el.homeCanvas?.addEventListener('pointercancel', () => clearTimeout(pressTimer));

  el.homeLocationChip?.addEventListener('click', (e) => { e.stopPropagation(); openSheet('settings', { category: 'location' }); });
  const toggleNotif = (e) => { e.stopPropagation(); if (state.openSheet === 'notif') closeAllSheets(); else openSheet('notif'); };
  const toggleSettings = (e) => { e.stopPropagation(); if (state.openSheet === 'settings') closeAllSheets(); else openSheet('settings'); };
  el.notifBellBtn?.addEventListener('click', toggleNotif);
  for (const b of el.dndToggleBtns) b.addEventListener('click', (e) => { e.stopPropagation(); toggleManualDnd(); });
  for (const b of el.feedNotifBtns) b.addEventListener('click', toggleNotif);
  for (const b of el.feedSettingsBtns) b.addEventListener('click', toggleSettings);
  el.notifCloseBtn?.addEventListener('click', (e) => { e.stopPropagation(); closeAllSheets(); });
  el.notifPrefsBtn?.addEventListener('click', (e) => { e.stopPropagation(); openSheet('settings', { category: 'notifications' }); });
  el.notifFilterAll?.addEventListener('click', () => { state.notifFilter = 'all'; renderNotificationCentre(); });
  el.notifFilterUnread?.addEventListener('click', () => { state.notifFilter = 'unread'; renderNotificationCentre(); });
  el.notifMarkAll?.addEventListener('click', () => void markAllNotificationsRead());
  el.notifClearAll?.addEventListener('click', () => void clearVisibleNotifications());
  el.notifBannerDismiss?.addEventListener('click', (e) => { e.stopPropagation(); hideNotifBanner(); });

  // Swipe-up to dismiss banner
  let bStartY = null;
  el.notifBanner?.addEventListener('pointerdown', (e) => { bStartY = e.clientY; });
  el.notifBanner?.addEventListener('pointerup', (e) => { if (bStartY !== null && e.clientY - bStartY < -28) hideNotifBanner(); bStartY = null; });

  // Dynamic Island toggle
  el.islandCapsule?.addEventListener('click', (e) => {
    e.stopPropagation();
    const b = state.activities?.bambu;
    if (!b || !b.active) return;
    const willExpand = !state.islandExpanded;
    if (willExpand) {
      closeSleepPopover();
      closeAllSheets();
    }
    state.islandExpanded = willExpand;
    el.islandExpanded.hidden = !state.islandExpanded;
    el.islandCapsule.setAttribute('aria-expanded', state.islandExpanded ? 'true' : 'false');
    if (state.islandExpanded) renderExpandedIsland(b);
  });

  // Settings & sheets
  el.settingsToggle?.addEventListener('click', (e) => { e.stopPropagation(); if (state.openSheet === 'settings') closeAllSheets(); else openSheet('settings'); });
  el.moreSettingsBtn?.addEventListener('click', (e) => { e.stopPropagation(); openSheet('settings'); });
  el.moreBriefingBtn?.addEventListener('click', (e) => { e.stopPropagation(); openBriefing('morning'); });
  el.settingsClose?.addEventListener('click', closeAllSheets);
  el.settingsBackBtn?.addEventListener('click', () => { el.settingsLayout.classList.remove('is-detail'); });
  el.settingsSearch?.addEventListener('input', () => { state.settingsSearch = el.settingsSearch.value; renderSettingsApp(); });
  el.sheetBackdrop?.addEventListener('click', closeAllSheets);
  el.weatherOutdoorTrigger?.addEventListener('click', (e) => { e.stopPropagation(); openSheet('weather'); });
  el.weatherIndoorTrigger?.addEventListener('click', (e) => { e.stopPropagation(); openSheet('indoor'); });
  el.precipWidgetBtn?.addEventListener('click', (e) => { e.stopPropagation(); openSheet('weather'); });
  el.aqiWidgetBtn?.addEventListener('click', (e) => { e.stopPropagation(); openSheet('aqi'); });
  el.weatherSheetClose?.addEventListener('click', closeAllSheets);
  el.aqiSheetClose?.addEventListener('click', closeAllSheets);
  el.indoorSheetClose?.addEventListener('click', closeAllSheets);
  el.articleSheetClose?.addEventListener('click', closeAllSheets);
  el.widgetEditorClose?.addEventListener('click', closeAllSheets);
  el.weOrientLand?.addEventListener('click', () => { state.widgetEditorOrient = 'landscape'; renderWidgetEditor(); });
  el.weOrientPort?.addEventListener('click', () => { state.widgetEditorOrient = 'portrait'; renderWidgetEditor(); });
  el.weRestoreBtn?.addEventListener('click', () => {
    const def = createDefaultV4Prefs();
    prefs.widgets[state.widgetEditorOrient] = def.widgets[state.widgetEditorOrient];
    persistPrefs(); renderWidgetEditor(); renderExtraWidgets();
  });
  el.briefingDismiss?.addEventListener('click', () => {
    if (state.activeBriefingKey) dismissBriefingKey(state.activeBriefingKey);
    closeAllSheets();
  });

  // Sleep popover
  el.sleepMoonChip?.addEventListener('click', (e) => { e.stopPropagation(); const h = el.sleepPopover.hidden; el.sleepPopover.hidden = !h; el.sleepMoonChip.setAttribute('aria-expanded', h ? 'true' : 'false'); });
  el.sleepStayAwakeBtn?.addEventListener('click', toggleStayAwakeTonight);
  el.sleepNowBtn?.addEventListener('click', sleepImmediately);
  el.sleepCurtain?.addEventListener('click', wakeFromSleep);
  document.addEventListener('click', (e) => { if (!el.sleepPopover.hidden && !e.target.closest('.sleep-moon-wrap')) closeSleepPopover(); });

  el.breakingDismiss?.addEventListener('click', (e) => { e.stopPropagation(); hideBreakingBand(); if (state.breakingQueue.length > 0) setTimeout(showNextBreaking, 1500); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeSleepPopover(); if (state.openSheet || state.islandExpanded) closeAllSheets(); } });

  for (const btn of el.tabButtons) btn.addEventListener('click', (e) => { e.stopPropagation(); if (btn.dataset.tab === 'home') void enterFullscreenAndWakeLock(); setActiveTab(btn.dataset.tab, { animate: true }); });
  for (const tile of el.appTiles) tile.addEventListener('click', (e) => { e.stopPropagation(); showSubApp(tile.dataset.app, { animate: true }); });
  for (const back of el.backBtns) {
    if (back.id === 'settings-back-btn') continue;
    back.addEventListener('click', (e) => { e.stopPropagation(); showSubApp('launcher', { animate: true, direction: 'back' }); });
  }
  for (const btn of el.appearanceBtns) btn.addEventListener('click', (e) => { e.stopPropagation(); prefs.appearance.mode = btn.dataset.appearance; persistPrefs(); applyAppearance(); });

  // Unified News & Markets personalisation buttons
  el.newsRefresh?.addEventListener('click', () => void pollAllNews(true));
  el.newsPrefsBtn?.addEventListener('click', () => openSheet('settings', { category: getNewsSection() === 'tech' ? 'techAi' : 'worldNews' }));
  el.newsFilterAi?.addEventListener('click', () => { prefs.techAi.aiOnly = !prefs.techAi.aiOnly; persistPrefs(); renderUnifiedNews(false); });
  for (const b of el.newsSectionBtns) {
    b.addEventListener('click', () => {
      prefs.news = { ...(prefs.news || {}), section: b.dataset.newsSection };
      persistPrefs();
      resetNewsHeaderVisibility();
      renderUnifiedNews(false);
    });
  }
  el.newsScroll?.addEventListener('scroll', () => {
    const sc = el.newsScroll;
    if (!sc || !el.viewNews) return;
    const y = sc.scrollTop;
    const delta = y - lastNewsScrollY;
    lastNewsScrollY = y;
    const nowMs = Date.now();
    if (y <= 16) {
      if (el.viewNews.classList.contains('is-header-hidden')) {
        el.viewNews.classList.remove('is-header-hidden');
        newsHeaderToggleLockUntil = nowMs + 320;
      }
      return;
    }
    if (nowMs < newsHeaderToggleLockUntil) return;
    if (delta > 14 && y > 56 && sc.scrollHeight - sc.clientHeight > 140) {
      if (!el.viewNews.classList.contains('is-header-hidden')) {
        el.viewNews.classList.add('is-header-hidden');
        newsHeaderToggleLockUntil = nowMs + 320;
      }
    } else if (delta < -14) {
      if (el.viewNews.classList.contains('is-header-hidden')) {
        el.viewNews.classList.remove('is-header-hidden');
        newsHeaderToggleLockUntil = nowMs + 320;
      }
    }
  }, { passive: true });
  for (const b of el.newsModeBtns) {
    b.addEventListener('click', () => {
      const m = b.dataset.newsMode;
      if (getNewsSection() === 'tech') {
        prefs.techAi.viewMode = m === 'following' ? 'for_you' : m;
      } else {
        prefs.worldNews.viewMode = m;
        if (m !== 'following') prefs.techAi.viewMode = m;
      }
      persistPrefs();
      renderUnifiedNews(false);
    });
  }

  el.marketsRefresh?.addEventListener('click', () => void pollMarkets(true));
  el.marketsWatchlistBtn?.addEventListener('click', () => openSheet('settings', { category: 'markets' }));
  for (const b of el.marketsRangeBtns) b.addEventListener('click', () => { prefs.markets.range = b.dataset.marketRange; persistPrefs(); applyLanguageToDom(); void pollMarkets(true); });

  el.nottRefresh?.addEventListener('click', () => void pollNottingham(true));
  for (const b of el.nottFilterBtns) b.addEventListener('click', () => { state.nottFilter = b.dataset.nottFilter; for (const x of el.nottFilterBtns) x.classList.toggle('is-active', x === b); renderNottingham(null, false); });
  el.liveworldRefresh?.addEventListener('click', () => void pollLiveWorld(true));
  el.mapModeUk?.addEventListener('click', () => { state.mapMode = 'uk'; el.mapModeUk.classList.add('is-active'); el.mapModeWorld.classList.remove('is-active'); drawLiveWorld(); });
  el.mapModeWorld?.addEventListener('click', () => { state.mapMode = 'world'; el.mapModeWorld.classList.add('is-active'); el.mapModeUk.classList.remove('is-active'); drawLiveWorld(); });
  for (const [btn, k] of [[el.layerPlanes, 'aircraft'], [el.layerQuakes, 'earthquakes'], [el.layerIss, 'iss']]) {
    btn?.addEventListener('click', () => { state.mapLayers[k] = !state.mapLayers[k]; btn.classList.toggle('is-active', state.mapLayers[k]); drawLiveWorld(); });
  }
  el.homeRefresh?.addEventListener('click', () => void pollHomeDevices());
  el.familyRefresh?.addEventListener('click', () => void pollFamily());
  el.discoverRefresh?.addEventListener('click', () => void pollDiscover(true));
  el.discoverNextFact?.addEventListener('click', () => { state.discoverFactIdx += 1; renderDiscover(null); });
  el.homeLitQuote?.addEventListener('click', (e) => {
    e.stopPropagation();
    openStandaloneLiterary('home');
  });
  el.homeScenePrev?.addEventListener('click', (e) => {
    e.stopPropagation();
    void advanceScene(0, -1);
  });
  el.homeSceneNext?.addEventListener('click', (e) => {
    e.stopPropagation();
    void advanceScene(0, 1);
  });
  el.homePhotoStage?.addEventListener('click', (e) => {
    const bodyApp = document.body.dataset.appearance;
    if (bodyApp === 'soft' || bodyApp === 'night') {
      e.stopPropagation();
      openStandaloneLiterary('home');
    }
  });
  el.litBackBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    closeStandaloneLiterary();
  });
  el.litNextBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    state.litQuoteOffset += 1;
    renderLiteraryClock({ animate: true });
  });
  el.litThemeBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    const cur = prefs.literaryClock?.theme || 'follow';
    const next = LITERARY_THEMES[(LITERARY_THEMES.indexOf(cur) + 1) % LITERARY_THEMES.length];
    prefs.literaryClock = { ...(prefs.literaryClock || {}), theme: next };
    persistPrefs();
    applyLiteraryThemeAndChrome();
    renderLiteraryClock({ animate: false });
  });
  el.litLangBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    const cur = prefs.literaryClock?.langMode || 'bilingual';
    const next = LITERARY_LANG_MODES[(LITERARY_LANG_MODES.indexOf(cur) + 1) % LITERARY_LANG_MODES.length];
    prefs.literaryClock = { ...(prefs.literaryClock || {}), langMode: next };
    persistPrefs();
    renderLiteraryClock({ animate: false });
  });
  el.viewLiterary?.addEventListener('click', (e) => {
    if (e.target.closest('button')) return;
    if (prefs.literaryClock?.showNav === false && !state.litIsScreensaver) {
      document.body.classList.toggle('lit-hide-nav');
    } else if (!isFullscreenActive()) {
      void enterFullscreenAndWakeLock();
    }
  });

  el.systemRefresh?.addEventListener('click', () => void pollSystem(true));

  el.viewHome.addEventListener('click', (e) => {
    if (e.target.closest('button, a')) return;
    if (!isFullscreenActive() || !(state.wakeLock && !state.wakeLock.released)) void enterFullscreenAndWakeLock();
  });

  document.addEventListener('fullscreenchange', () => setTimeout(syncViewportHeight, 120));
  window.addEventListener('resize', syncViewportHeight);
  window.addEventListener('orientationchange', () => setTimeout(syncViewportHeight, 150));
  window.visualViewport?.addEventListener('resize', syncViewportHeight);
  document.addEventListener('visibilitychange', () => {
    document.body.classList.toggle('is-paused', document.hidden);
    if (!document.hidden) {
      syncViewportHeight();
      updateClock();
      void pollWeather();
      void pollHomeDevices();
      void syncNotificationsAndActivities();
      void checkAppVersion();
      if (state.activeTab === 'literary') {
        renderLiteraryClock({ animate: false });
        scheduleNextLiteraryMinute();
      }
    }
  });
  window.addEventListener('online', () => { void pollWeather(); void pollBreaking(); void syncNotificationsAndActivities(); void checkAppVersion(); connectEventStream(); });
  window.addEventListener('offline', () => { updateConnectionAlert(true, t().offlineShort); });
}

function init() {
  const cleanedUrl = cleanCacheBustUrl(window.location.href);
  if (cleanedUrl && window.history?.replaceState) {
    try { window.history.replaceState(null, '', cleanedUrl); } catch {}
  }
  syncViewportHeight();
  applyLanguageToDom();
  applyAppearance();
  bindEvents();
  evaluateSleepMode(new Date());
  updateClock();
  renderExtraWidgets();
  requestAnimationFrame(() => positionTabIndicator(false));
  setInterval(updateClock, 1000);

  void ensureLiteraryDb();
  void loadMedia();
  void loadQuekiShortcut();
  void fetchServerRules();
  void syncNotificationsAndActivities();
  void checkAppVersion();
  connectEventStream();

  if (!state.isSleeping) {
    void pollWeather();
    void pollHomeDevices();
    void pollBreaking();
  }

  // Fallback polling for notifications/activities on older browsers or dropped SSE
  setInterval(() => { if (!document.hidden && !state.isSleeping && !state.sseConnected) void syncNotificationsAndActivities(); }, FALLBACK_POLL_MS);
  setInterval(() => { if (!document.hidden) void checkAppVersion(); }, 5 * 60_000);
  setInterval(() => { if (!document.hidden && pendingServerVersion) maybeAutoUpdateToVersion(pendingServerVersion); }, 15_000);
  setInterval(() => { if (!document.hidden && !state.isSleeping) void pollWeather(); }, WEATHER_POLL_MS);
  setInterval(() => { if (!document.hidden && !state.isSleeping) void pollHomeDevices(); }, HOME_POLL_MS);
  setInterval(() => { if (!document.hidden && !state.isSleeping) void pollBreaking(); }, BREAKING_POLL_MS);
  setInterval(() => { if (!document.hidden && !state.isSleeping && state.activeTab === 'news') void pollAllNews(false); }, NEWS_POLL_MS);
  setInterval(() => { if (!document.hidden && !state.isSleeping && state.activeTab === 'markets') void pollMarkets(false); }, MARKETS_POLL_MS);
  setInterval(() => { if (!document.hidden && !state.isSleeping && state.activeTab === 'more' && state.activeApp === 'liveworld') void pollLiveWorld(false); }, LIVE_WORLD_POLL_MS);
}

init();

// Per-browser setup. Reuse the location editor so search and saving stay consistent.
function welcome() {
  try { if (localStorage.getItem('nl-welcome-1')) return; } catch { return; }
  const sheet = document.createElement('section');
  sheet.className = 'nl-welcome';
  sheet.setAttribute('role','dialog');
  sheet.setAttribute('aria-modal','true');
  sheet.setAttribute('aria-label','NimbusOS setup');
  const card = document.createElement('div');
  sheet.appendChild(card);
  document.body.appendChild(sheet);
  function show(code) {
    const tr = code === 'tr';
    card.textContent = '';
    function add(tag, text, fn) {
      const node = document.createElement(tag);
      node.textContent = text;
      if (fn) node.onclick = fn;
      card.appendChild(node);
      return node;
    }
    add('small','NimbusOS');
    add('h2',tr ? 'Hoş geldin' : 'Welcome home');
    add('p',tr ? 'Hava durumu için şehrini seç veya Nottingham ile başla. Bu tabletteki tercihlerini Ayarlar’dan değiştirebilirsin.' : 'Choose your city for weather or start with Nottingham. You can change your preferences in Settings on this tablet.');
    add('button',tr ? 'English' : 'Türkçe',()=>show(tr?'en':'tr'));
    function finish(city) {
      if (lang() !== code) switchLanguage();
      try { localStorage.setItem('nl-welcome-1','1'); } catch {}
      sheet.remove();
      if (city) openSheet('settings',{category:'location'});
    }
    add('button',tr?'Nottingham ile başla':'Use Nottingham',()=>finish(false));
    add('button',tr?'Şehrimi seç':'Choose my city',()=>finish(true)).focus();
  }
  sheet.onkeydown = event => {
    if (event.key === 'Tab') {
      const buttons = card.querySelectorAll('button');
      const first = buttons[0], last = buttons[buttons.length-1];
      if (event.shiftKey && document.activeElement === first) {event.preventDefault();last.focus();}
      else if (!event.shiftKey && document.activeElement === last) {event.preventDefault();first.focus();}
    }
  };
  show(lang());
}
welcome();

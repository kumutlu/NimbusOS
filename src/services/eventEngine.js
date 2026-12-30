import path from 'node:path';
import {
  evaluateBambuTransition,
  evaluateBreakingTransition,
  evaluateFamilyTransition,
  evaluateHomeServerTransition,
  evaluateHumidityTransition,
  evaluateWeatherTransition,
} from './notificationRules.js';
import { readJsonSyncSafe, resolveStateDir, writeJsonAtomic } from './preferencesService.js';

export function createEventEngine(options = {}) {
  const nowFn = options.nowFn || (() => Date.now());
  const stateDir = options.stateDir || resolveStateDir();
  const stateFilePath = options.stateFilePath || path.join(stateDir, 'engine-state.json');
  const persist = options.persist !== false;

  const notificationService = options.notificationService;
  const activityService = options.activityService;
  const preferencesService = options.preferencesService;
  const homeLocalService = options.homeLocalService;
  const weatherService = options.weatherService;
  const breakingService = options.breakingService;

  const loaded = persist ? readJsonSyncSafe(stateFilePath, {}) : {};
  let state = {
    bambu: loaded?.bambu || {},
    humidity: loaded?.humidity || {},
    weather: loaded?.weather || {},
    breaking: loaded?.breaking || {},
    homeServer: loaded?.homeServer || {},
    family: loaded?.family || {},
  };

  let timers = [];
  let running = false;
  let savePromise = Promise.resolve();
  let lastActivityHash = '';

  function persistState() {
    if (!persist) return Promise.resolve();
    const snap = structuredClone(state);
    savePromise = savePromise.then(() => writeJsonAtomic(stateFilePath, snap)).catch(() => {});
    return savePromise;
  }

  async function emitNotifications(list) {
    if (!notificationService || !Array.isArray(list) || list.length === 0) return;
    for (const item of list) {
      await notificationService.add(item);
    }
  }

  function broadcastActivityIfChanged() {
    if (!activityService || !notificationService) return;
    const snap = activityService.getActivities();
    const hash = JSON.stringify(snap.bambu || null);
    if (hash !== lastActivityHash) {
      lastActivityHash = hash;
      notificationService.publishActivity(snap);
    }
  }

  async function processBambuStatus(bambuStatus) {
    const rules = preferencesService.getRules().bambu;
    const res = evaluateBambuTransition(state.bambu, bambuStatus, rules, nowFn());
    state.bambu = res.nextState;
    activityService?.updateBambu(bambuStatus, { completedEvent: res.completedEvent });
    broadcastActivityIfChanged();
    await emitNotifications(res.notifications);
    await persistState();
    return res;
  }

  async function processHumidityStatus(humidityStatus) {
    const rules = preferencesService.getRules().humidity;
    const res = evaluateHumidityTransition(state.humidity, humidityStatus, rules, nowFn());
    state.humidity = res.nextState;
    await emitNotifications(res.notifications);
    await persistState();
    return res;
  }

  async function processWeather(weatherPayload) {
    const rules = preferencesService.getRules().weather;
    const res = evaluateWeatherTransition(state.weather, weatherPayload, rules, nowFn());
    state.weather = res.nextState;
    await emitNotifications(res.notifications);
    await persistState();
    return res;
  }

  async function processBreaking(breakingPayload) {
    const rules = preferencesService.getRules().news;
    const items = Array.isArray(breakingPayload?.items) ? breakingPayload.items : [];
    const res = evaluateBreakingTransition(state.breaking, items, rules, nowFn());
    state.breaking = res.nextState;
    await emitNotifications(res.notifications);
    await persistState();
    return res;
  }

  async function processSystem(systemPayload) {
    const rules = preferencesService.getRules().homeServer;
    const res = evaluateHomeServerTransition(state.homeServer, systemPayload, rules, nowFn());
    state.homeServer = res.nextState;
    await emitNotifications(res.notifications);
    await persistState();
    return res;
  }

  async function processFamily(familyPayload) {
    const rules = preferencesService.getRules().family;
    const res = evaluateFamilyTransition(state.family, familyPayload, rules, nowFn());
    state.family = res.nextState;
    await emitNotifications(res.notifications);
    await persistState();
    return res;
  }

  async function tickHome() {
    if (!homeLocalService) return;
    try {
      const home = await homeLocalService.getHomeDevices();
      const devices = Array.isArray(home?.devices) ? home.devices : [];
      const bambu = devices.find((d) => d.id === 'bambu-a1');
      const hum = devices.find((d) => d.id === 'bambulab-humidity');
      if (bambu) await processBambuStatus(bambu);
      if (hum) await processHumidityStatus(hum);
    } catch {}
  }

  async function tickSystem() {
    if (!homeLocalService) return;
    try {
      await processSystem(await homeLocalService.getSystemStatus());
    } catch {}
  }

  async function tickWeather() {
    if (!weatherService) return;
    try {
      await processWeather(await weatherService.getWeather());
    } catch {}
  }

  async function tickBreaking() {
    if (!breakingService) return;
    try {
      await processBreaking(await breakingService.getBreaking());
    } catch {}
  }

  function start() {
    if (running) return;
    running = true;

    const addInterval = (fn, ms) => {
      const id = setInterval(() => {
        if (running) void fn();
      }, ms);
      if (id.unref) id.unref();
      timers.push(id);
    };

    // Initial non-blocking warm-up (remember: rules never emit fake historical alerts on startup!)
    setTimeout(() => { if (running) void tickHome(); }, 3000).unref?.();
    setTimeout(() => { if (running) void tickWeather(); }, 5000).unref?.();
    setTimeout(() => { if (running) void tickBreaking(); }, 7000).unref?.();
    setTimeout(() => { if (running) void tickSystem(); }, 10000).unref?.();

    addInterval(tickHome, 15_000);
    addInterval(tickSystem, 60_000);
    addInterval(tickBreaking, 90_000);
    addInterval(tickWeather, 5 * 60_000);
    addInterval(broadcastActivityIfChanged, 5_000);
  }

  async function stop() {
    running = false;
    for (const id of timers) clearInterval(id);
    timers = [];
    await savePromise;
  }

  function getEngineState() {
    return structuredClone(state);
  }

  return {
    start,
    stop,
    processBambuStatus,
    processHumidityStatus,
    processWeather,
    processBreaking,
    processSystem,
    processFamily,
    tickHome,
    tickSystem,
    tickWeather,
    tickBreaking,
    getEngineState,
  };
}

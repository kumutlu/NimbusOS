import { DEVICE_PROFILE_PRESETS, getActiveHomeLocation } from './deviceStore.js';
import { TECH_INTERESTS, WORLD_COUNTRIES, WORLD_TOPICS } from './personalisation.js';

export const SETTINGS_CATEGORIES = Object.freeze([
  { id: 'general', color: '#64748b', icon: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>' },
  { id: 'location', color: '#0ea5e9', icon: '<path d="M12 21s7-5.5 7-11a7 7 0 1 0-14 0c0 5.5 7 11 7 11Z"/><circle cx="12" cy="10" r="2"/>' },
  { id: 'appearance', color: '#6366f1', icon: '<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 0 0 18Z" fill="currentColor" stroke="none"/>' },
  { id: 'literaryClock', color: '#9c7322', icon: '<path d="M2 5.5A2.5 2.5 0 0 1 4.5 3H12v17H4.5A2.5 2.5 0 0 0 2 22Z"/><path d="M22 5.5A2.5 2.5 0 0 0 19.5 3H12v17h7.5A2.5 2.5 0 0 1 22 22Z"/>' },
  { id: 'homeScreen', color: '#3b82f6', icon: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5.2v-6.2H9.2V21H4a1 1 0 0 1-1-1Z"/>' },
  { id: 'widgets', color: '#8b5cf6', icon: '<rect x="3" y="3" width="8" height="8" rx="2"/><rect x="13" y="3" width="8" height="8" rx="2"/><rect x="3" y="13" width="8" height="8" rx="2"/><rect x="13" y="13" width="8" height="8" rx="2"/>' },
  { id: 'weather', color: '#0284c7', icon: '<path d="M7 18h10a4 4 0 0 0 .8-7.9A5.5 5.5 0 0 0 7.2 10 3.5 3.5 0 0 0 7 18Z"/>' },
  { id: 'worldNews', color: '#ef4444', icon: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a13.5 13.5 0 0 1 0 18M12 3a13.5 13.5 0 0 0 0 18"/>' },
  { id: 'techAi', color: '#2563eb', icon: '<path d="M10.5 3.5c0 4.5-3 7.5-7.5 8 4.5.5 7.5 3.5 7.5 8 0-4.5 3-7.5 7.5-8-4.5-.5-7.5-3.5-7.5-8Z"/>' },
  { id: 'markets', color: '#10b981', icon: '<path d="M4 19V5M4 19h16"/><path d="m7 14 4-4 3.5 3L20 7"/>' },
  { id: 'myHome', color: '#f59e0b', icon: '<path d="M4 20h16M6 20V8l6-4 6 4v12"/><path d="M9 14h6M12 9v5"/>' },
  { id: 'family', color: '#ec4899', icon: '<path d="M12 20.5s-7.5-4.6-9.2-9A5.4 5.4 0 0 1 12 7a5.4 5.4 0 0 1 9.2 4.5c-1.7 4.4-9.2 9-9.2 9Z"/>' },
  { id: 'notifications', color: '#f43f5e', icon: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>' },
  { id: 'liveActivities', color: '#14b8a6', icon: '<rect x="3" y="8" width="18" height="8" rx="4"/><circle cx="8" cy="12" r="2" fill="currentColor" stroke="none"/>' },
  { id: 'displaySleep', color: '#4f46e5', icon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z"/>' },
  { id: 'privacy', color: '#059669', icon: '<path d="M12 3 5 6v6c0 5 3.5 8 7 9 3.5-1 7-4 7-9V6l-7-3Z"/>' },
  { id: 'systemInfo', color: '#475569', icon: '<circle cx="12" cy="12" r="9"/><path d="M12 10v6M12 7h.01"/>' },
]);

function el(tag, className, text) {
  const n = document.createElement(tag);
  if (className) n.className = className;
  if (text !== undefined && text !== null) n.textContent = text;
  return n;
}

function makeSwitch(on, onToggle, label = '') {
  const btn = el('button', `ios-switch${on ? ' is-on' : ''}`);
  btn.type = 'button';
  btn.setAttribute('role', 'switch');
  btn.setAttribute('aria-checked', on ? 'true' : 'false');
  if (label) btn.setAttribute('aria-label', label);
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    const next = !btn.classList.contains('is-on');
    btn.classList.toggle('is-on', next);
    btn.setAttribute('aria-checked', next ? 'true' : 'false');
    onToggle(next);
  });
  return btn;
}

function makeRow(labelText, control, subText = '') {
  const row = el('div', 'settings-row');
  const copy = el('div', 'settings-row-copy');
  copy.appendChild(el('span', 'settings-row-label', labelText));
  if (subText) copy.appendChild(el('span', 'settings-row-sub', subText));
  row.append(copy, control);
  return row;
}

function makeNumInput(val, min, max, onChange) {
  const input = el('input', 'settings-input settings-num');
  input.type = 'number';
  input.min = String(min);
  input.max = String(max);
  input.value = String(val ?? '');
  input.addEventListener('change', () => {
    const n = Number(input.value);
    if (Number.isFinite(n)) onChange(Math.max(min, Math.min(max, n)));
  });
  return input;
}

function makeChipSet(items, selectedIds, lang, onToggle) {
  const wrap = el('div', 'chip-grid');
  const set = new Set(selectedIds || []);
  for (const item of items) {
    const btn = el('button', `topic-chip${set.has(item.id) ? ' is-selected' : ''}`, lang === 'tr' ? item.tr : item.en);
    btn.type = 'button';
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const nowSel = !set.has(item.id);
      if (nowSel) set.add(item.id);
      else set.delete(item.id);
      btn.classList.toggle('is-selected', nowSel);
      onToggle([...set]);
    });
    wrap.appendChild(btn);
  }
  return wrap;
}

export function renderSettingsNav(navEl, { activeCat, searchQuery, lang, v4, onSelect }) {
  navEl.replaceChildren();
  const q = String(searchQuery || '').trim().toLowerCase();
  for (const cat of SETTINGS_CATEGORIES) {
    const label = v4.settingsCats[cat.id] || cat.id;
    if (q && !label.toLowerCase().includes(q) && !cat.id.toLowerCase().includes(q)) continue;
    const btn = el('button', `settings-nav-btn${activeCat === cat.id ? ' is-active' : ''}`);
    btn.type = 'button';
    btn.dataset.settingsCat = cat.id;
    const iconBox = el('span', 's-cat-icon');
    iconBox.style.background = cat.color;
    iconBox.innerHTML = `<svg class="ui-svg ui-svg-xs" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${cat.icon}</svg>`;
    btn.append(iconBox, el('span', '', label));
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      onSelect(cat.id);
    });
    navEl.appendChild(btn);
  }
}

export function renderSettingsDetail(container, ctx) {
  const { cat, prefs, rules, lang, d, v4, sysInfo, worldSources, techSources, marketCatalog, literaryMeta, climateSensors, onPrefChange, onRuleChange, onResetSection, onRestoreAll, onOpenWidgetEditor, onOpenBriefing, onOpenLiteraryPreview, onLiteraryNextQuote, onSwitchLang, onToggleFullscreen, isFullscreen, onLocationSearch, onSelectLocation, onSetHomeLocation, onRemoveLocation, onUseDeviceGeo, onToggleAppearance, onCycleNight, locSearchState } = ctx;
  container.replaceChildren();

  const head = el('div', 'settings-detail-head');
  head.appendChild(el('h3', 'settings-detail-title', v4.settingsCats[cat] || cat));
  if (['location', 'literaryClock', 'homeScreen', 'weather', 'worldNews', 'techAi', 'markets', 'notifications', 'liveActivities', 'displaySleep', 'dnd'].includes(cat)) {
    const rst = el('button', 'notif-ghost-btn', v4.settingsResetSection);
    rst.type = 'button';
    rst.addEventListener('click', (e) => { e.stopPropagation(); onResetSection(cat); });
    head.appendChild(rst);
  }
  container.appendChild(head);

  const list = () => el('div', 'settings-list');

  if (cat === 'general') {
    const box = list();
    const langBtn = el('button', 'ctrl-btn', lang === 'en' ? 'English → TR' : 'Türkçe → EN');
    langBtn.type = 'button';
    langBtn.addEventListener('click', (e) => { e.stopPropagation(); onSwitchLang(); });
    box.appendChild(makeRow(d.settingLangLabel, langBtn));

    const profileSel = el('select', 'settings-select');
    for (const p of DEVICE_PROFILE_PRESETS) {
      const opt = el('option', '', lang === 'tr' ? p.labelTr : p.labelEn);
      opt.value = p.id;
      if (prefs.general.deviceProfile === p.id) opt.selected = true;
      profileSel.appendChild(opt);
    }
    profileSel.addEventListener('change', () => onPrefChange('general', { deviceProfile: profileSel.value }));
    box.appendChild(makeRow(v4.deviceProfileLabel, profileSel));

    const nameInput = el('input', 'settings-input');
    nameInput.type = 'text';
    nameInput.placeholder = lang === 'tr' ? 'Örn. Mutfak Ekranı' : 'e.g. Kitchen Display';
    nameInput.value = prefs.general.customDeviceName || '';
    nameInput.addEventListener('change', () => onPrefChange('general', { customDeviceName: nameInput.value.trim().slice(0, 40) }));
    box.appendChild(makeRow(v4.deviceNameLabel, nameInput));

    const unitSel = el('select', 'settings-select');
    for (const [val, lbl] of [['metric', v4.unitsMetric], ['imperial', v4.unitsImperial]]) {
      const opt = el('option', '', lbl);
      opt.value = val;
      if (prefs.general.units === val) opt.selected = true;
      unitSel.appendChild(opt);
    }
    unitSel.addEventListener('change', () => onPrefChange('general', { units: unitSel.value }));
    box.appendChild(makeRow(v4.unitsLabel, unitSel));
    container.appendChild(box);

    const restoreBtn = el('button', 'danger-btn', v4.settingsRestoreAll);
    restoreBtn.type = 'button';
    restoreBtn.style.alignSelf = 'flex-start';
    restoreBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (window.confirm(v4.settingsRestoreConfirm)) onRestoreAll();
    });
    container.appendChild(restoreBtn);
    return;
  }

  if (cat === 'location') {
    const searchRow = el('div', '');
    searchRow.style.display = 'flex';
    searchRow.style.gap = '8px';
    const inp = el('input', 'settings-input');
    inp.style.flex = '1';
    inp.type = 'search';
    inp.placeholder = v4.locSearchPlaceholder;
    inp.value = locSearchState.query || '';
    const goBtn = el('button', 'ctrl-btn is-active', v4.locSearchBtn);
    goBtn.type = 'button';
    const run = () => onLocationSearch(inp.value);
    goBtn.addEventListener('click', (e) => { e.stopPropagation(); run(); });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); run(); } });
    searchRow.append(inp, goBtn);
    container.appendChild(searchRow);

    if (locSearchState.results && locSearchState.results.length > 0) {
      const resBox = list();
      for (const r of locSearchState.results) {
        const row = el('div', 'loc-result-row');
        const info = el('div', '');
        info.appendChild(el('div', 'settings-row-label', r.name));
        info.appendChild(el('div', 'settings-row-sub', [r.admin1, r.country, r.timezone].filter(Boolean).join(' • ')));
        const addBtn = el('button', 'ctrl-btn', '+ Add');
        addBtn.type = 'button';
        addBtn.addEventListener('click', (e) => { e.stopPropagation(); onSelectLocation(r); });
        row.append(info, addBtn);
        resBox.appendChild(row);
      }
      container.appendChild(resBox);
    } else if (locSearchState.searched) {
      container.appendChild(el('div', 'settings-hint', v4.locNoResults));
    }

    const geoBtn = el('button', 'ctrl-btn', v4.locCurrentBtn);
    geoBtn.type = 'button';
    geoBtn.style.alignSelf = 'flex-start';
    geoBtn.addEventListener('click', (e) => { e.stopPropagation(); onUseDeviceGeo(); });
    container.appendChild(geoBtn);

    container.appendChild(el('div', 'settings-group-label', v4.locSavedTitle));
    const savedBox = list();
    const activeHome = getActiveHomeLocation(prefs);
    for (const loc of prefs.location.saved || []) {
      const row = el('div', 'loc-result-row');
      const info = el('div', '');
      info.appendChild(el('div', 'settings-row-label', loc.name));
      info.appendChild(el('div', 'settings-row-sub', [loc.country, loc.timezone].filter(Boolean).join(' • ')));
      const btns = el('div', '');
      btns.style.display = 'flex';
      btns.style.gap = '6px';
      if (loc.id === activeHome.id) {
        btns.appendChild(el('span', 'state-pill is-up', v4.locUseHome));
      } else {
        const useBtn = el('button', 'notif-ghost-btn', v4.locSetHome);
        useBtn.type = 'button';
        useBtn.addEventListener('click', (e) => { e.stopPropagation(); onSetHomeLocation(loc.id); });
        const rmBtn = el('button', 'notif-ghost-btn', v4.locRemove);
        rmBtn.type = 'button';
        rmBtn.addEventListener('click', (e) => { e.stopPropagation(); onRemoveLocation(loc.id); });
        btns.append(useBtn, rmBtn);
      }
      row.append(info, btns);
      savedBox.appendChild(row);
    }
    container.appendChild(savedBox);

    const tzBox = list();
    const tzInp = el('input', 'settings-input');
    tzInp.placeholder = v4.locTimezoneAuto;
    tzInp.value = prefs.location.manualTimezone || '';
    tzInp.addEventListener('change', () => onPrefChange('location', { manualTimezone: tzInp.value.trim() }));
    tzBox.appendChild(makeRow(v4.locTimezoneOverride, tzInp));
    container.appendChild(tzBox);
    return;
  }

  if (cat === 'appearance') {
    const seg = el('div', 'appearance-segmented is-full');
    for (const [mode, lbl] of [['smart', d.appearanceSmart], ['soft', d.appearanceSoft], ['glass', d.appearanceGlass], ['paper', d.appearancePaper], ['night', d.appearanceNight]]) {
      const b = el('button', `appearance-btn${prefs.appearance.mode === mode ? ' is-active' : ''}`, lbl);
      b.type = 'button';
      b.addEventListener('click', (e) => { e.stopPropagation(); onToggleAppearance(mode); });
      seg.appendChild(b);
    }
    container.appendChild(seg);
    container.appendChild(el('div', 'settings-hint', d.appearanceSmartHint));
    const box = list();
    const nBtn = el('button', 'ctrl-btn', prefs.appearance.nightMode === 'night' ? d.nightNight : prefs.appearance.nightMode === 'day' ? d.nightDay : d.nightAuto);
    nBtn.type = 'button';
    nBtn.addEventListener('click', (e) => { e.stopPropagation(); onCycleNight(); });
    box.appendChild(makeRow(d.settingNightLabel, nBtn));
    const curStyle = prefs.homeScreen?.visualStyle === 'nature' ? 'nature' : 'futuristic';
    const artSeg = el('div', 'appearance-segmented');
    for (const [val, lbl] of [['futuristic', d.visualStyleFuturistic], ['nature', d.visualStyleNature]]) {
      const ab = el('button', `appearance-btn${curStyle === val ? ' is-active' : ''}`, lbl);
      ab.type = 'button';
      ab.addEventListener('click', (e) => { e.stopPropagation(); onPrefChange('homeScreen', { visualStyle: val }); });
      artSeg.appendChild(ab);
    }
    box.appendChild(makeRow(d.visualStyleLabel, artSeg));
    container.appendChild(box);
    return;
  }

  if (cat === 'homeScreen') {
    const box = list();
    box.appendChild(makeRow(v4.showFactsLabel, makeSwitch(prefs.homeScreen.showFacts !== false, (v) => onPrefChange('homeScreen', { showFacts: v }))));
    box.appendChild(makeRow(v4.showTasksLabel, makeSwitch(prefs.homeScreen.showTasksShortcut !== false, (v) => onPrefChange('homeScreen', { showTasksShortcut: v }))));
    box.appendChild(makeRow(v4.briefingMorningToggle, makeSwitch(prefs.homeScreen.briefingMorningEnabled !== false, (v) => onPrefChange('homeScreen', { briefingMorningEnabled: v }))));
    box.appendChild(makeRow(v4.briefingEveningToggle, makeSwitch(prefs.homeScreen.briefingEveningEnabled !== false, (v) => onPrefChange('homeScreen', { briefingEveningEnabled: v }))));
    container.appendChild(box);

    const actions = el('div', '');
    actions.style.display = 'flex';
    actions.style.gap = '8px';
    actions.style.flexWrap = 'wrap';
    const bm = el('button', 'ctrl-btn', v4.briefingOpenMorning);
    bm.type = 'button';
    bm.addEventListener('click', (e) => { e.stopPropagation(); onOpenBriefing('morning'); });
    const be = el('button', 'ctrl-btn', v4.briefingOpenEvening);
    be.type = 'button';
    be.addEventListener('click', (e) => { e.stopPropagation(); onOpenBriefing('evening'); });
    actions.append(bm, be);
    container.appendChild(actions);
    return;
  }

  if (cat === 'widgets') {
    container.appendChild(el('div', 'settings-hint', v4.widgetEditorSub));
    const btn = el('button', 'ctrl-btn is-active', v4.editHomeScreen);
    btn.type = 'button';
    btn.style.alignSelf = 'flex-start';
    btn.addEventListener('click', (e) => { e.stopPropagation(); onOpenWidgetEditor(); });
    container.appendChild(btn);
    return;
  }

  if (cat === 'weather') {
    const wp = prefs.weather || {};
    const rh = rules?.humidity || {};
    const rw = rules?.weather || {};

    container.appendChild(el('div', 'settings-group-label', v4.indoorSettingsGroup));
    const inBox = list();
    inBox.appendChild(makeRow(v4.settingShowIndoorTemp, makeSwitch(wp.showIndoorTemp !== false, (v) => onPrefChange('weather', { showIndoorTemp: v }))));
    inBox.appendChild(makeRow(v4.settingShowIndoorHum, makeSwitch(wp.showIndoorHumidity !== false, (v) => onPrefChange('weather', { showIndoorHumidity: v }))));

    const sensorSel = el('select', 'settings-select');
    const sensorList = Array.isArray(climateSensors) && climateSensors.length > 0
      ? climateSensors
      : [{ id: 'bambulab-humidity', name: 'Indoor Sensor' }];
    for (const s of sensorList) {
      const opt = el('option', '', s.name);
      opt.value = s.id;
      if ((wp.indoorSensorId || 'bambulab-humidity') === s.id) opt.selected = true;
      sensorSel.appendChild(opt);
    }
    sensorSel.addEventListener('change', () => onPrefChange('weather', { indoorSensorId: sensorSel.value }));
    inBox.appendChild(makeRow(v4.settingSelectIndoorSensor, sensorSel));

    const lblInp = el('input', 'settings-input');
    lblInp.type = 'text';
    lblInp.maxLength = 28;
    lblInp.placeholder = v4.settingIndoorDisplayPlaceholder;
    lblInp.value = wp.indoorDisplayLabel || '';
    lblInp.addEventListener('change', () => onPrefChange('weather', { indoorDisplayLabel: lblInp.value.trim() }));
    inBox.appendChild(makeRow(v4.settingIndoorDisplayLabel, lblInp));

    const unitSeg = el('div', 'appearance-segmented');
    for (const [u, uLbl] of [['metric', '°C'], ['imperial', '°F']]) {
      const b = el('button', `appearance-btn${(prefs.general?.units || 'metric') === u ? ' is-active' : ''}`, uLbl);
      b.type = 'button';
      b.addEventListener('click', (e) => { e.stopPropagation(); onPrefChange('general', { units: u }); });
      unitSeg.appendChild(b);
    }
    inBox.appendChild(makeRow(v4.settingTempUnits, unitSeg));

    inBox.appendChild(makeRow(v4.ruleHumWarn, makeNumInput(rh.highWarning ?? 60, 20, 95, (v) => onRuleChange({ humidity: { highWarning: v } }))));
    inBox.appendChild(makeRow(v4.ruleHumLow, makeNumInput(rh.lowWarning ?? 30, 5, 60, (v) => onRuleChange({ humidity: { lowWarning: v } }))));
    inBox.appendChild(makeRow(v4.ruleTempHigh, makeNumInput(rh.highTempC ?? 28, 15, 50, (v) => onRuleChange({ humidity: { highTempC: v } }))));
    inBox.appendChild(makeRow(v4.ruleTempLow, makeNumInput(rh.lowTempC ?? 10, -10, 25, (v) => onRuleChange({ humidity: { lowTempC: v } }))));
    container.appendChild(inBox);

    container.appendChild(el('div', 'settings-group-label', v4.outdoorSettingsGroup));
    const box = list();
    box.appendChild(makeRow(v4.ruleRainProb, makeNumInput(rw.rainProbThreshold ?? 70, 20, 100, (v) => onRuleChange({ weather: { rainProbThreshold: v } }))));
    box.appendChild(makeRow(v4.ruleWindKmh, makeNumInput(rw.windKmhThreshold ?? 50, 20, 140, (v) => onRuleChange({ weather: { windKmhThreshold: v } }))));
    box.appendChild(makeRow(v4.ruleLowTemp, makeNumInput(rw.lowTempC ?? 2, -20, 20, (v) => onRuleChange({ weather: { lowTempC: v } }))));
    box.appendChild(makeRow(v4.ruleHighTemp, makeNumInput(rw.highTempC ?? 28, 18, 50, (v) => onRuleChange({ weather: { highTempC: v } }))));
    box.appendChild(makeRow(v4.ruleFrost, makeSwitch(rw.frostRisk !== false, (v) => onRuleChange({ weather: { frostRisk: v } }))));
    box.appendChild(makeRow(v4.ruleAqi, makeSwitch(rw.aqiChange !== false, (v) => onRuleChange({ weather: { aqiChange: v } }))));
    container.appendChild(box);
    return;
  }

  if (cat === 'worldNews') {
    const box = list();
    const langSel = el('select', 'settings-select');
    for (const [val, lbl] of [['both', v4.worldLangBoth], ['en', v4.worldLangEn], ['tr', v4.worldLangTr]]) {
      const opt = el('option', '', lbl);
      opt.value = val;
      if (prefs.worldNews.languages === val) opt.selected = true;
      langSel.appendChild(opt);
    }
    langSel.addEventListener('change', () => onPrefChange('worldNews', { languages: langSel.value }));
    box.appendChild(makeRow(v4.worldLangLabel, langSel));
    container.appendChild(box);

    container.appendChild(el('div', 'settings-group-label', v4.worldCountriesLabel));
    container.appendChild(makeChipSet(WORLD_COUNTRIES, prefs.worldNews.countries, lang, (next) => onPrefChange('worldNews', { countries: next })));
    container.appendChild(el('div', 'settings-group-label', v4.worldTopicsLabel));
    container.appendChild(makeChipSet(WORLD_TOPICS, prefs.worldNews.topics, lang, (next) => onPrefChange('worldNews', { topics: next })));

    if (Array.isArray(worldSources) && worldSources.length > 0) {
      container.appendChild(el('div', 'settings-group-label', v4.worldSourcesLabel));
      const sBox = list();
      const disabled = new Set(prefs.worldNews.disabledSources || []);
      for (const s of worldSources) {
        sBox.appendChild(makeRow(s.name, makeSwitch(!disabled.has(s.id), (on) => {
          if (on) disabled.delete(s.id); else disabled.add(s.id);
          onPrefChange('worldNews', { disabledSources: [...disabled] });
        }), s.lang?.toUpperCase()));
      }
      container.appendChild(sBox);
    }
    return;
  }

  if (cat === 'techAi') {
    const box = list();
    box.appendChild(makeRow(d.aiOnly, makeSwitch(Boolean(prefs.techAi.aiOnly), (v) => onPrefChange('techAi', { aiOnly: v }))));
    container.appendChild(box);
    container.appendChild(el('div', 'settings-group-label', v4.techInterestsLabel));
    container.appendChild(makeChipSet(TECH_INTERESTS, prefs.techAi.interests, lang, (next) => onPrefChange('techAi', { interests: next })));
    if (Array.isArray(techSources) && techSources.length > 0) {
      container.appendChild(el('div', 'settings-group-label', v4.worldSourcesLabel));
      const sBox = list();
      const disabled = new Set(prefs.techAi.disabledSources || []);
      for (const s of techSources) {
        sBox.appendChild(makeRow(s.name, makeSwitch(!disabled.has(s.id), (on) => {
          if (on) disabled.delete(s.id); else disabled.add(s.id);
          onPrefChange('techAi', { disabledSources: [...disabled] });
        }), s.lang?.toUpperCase()));
      }
      container.appendChild(sBox);
    }
    return;
  }

  if (cat === 'markets') {
    const box = list();
    box.appendChild(makeRow(v4.marketsPctAlertLabel, makeNumInput(prefs.markets.pctAlertThreshold ?? 5, 1, 50, (v) => onPrefChange('markets', { pctAlertThreshold: v }))));
    container.appendChild(box);
    container.appendChild(el('div', 'settings-group-label', v4.marketsWatchlistLabel));
    const chips = (marketCatalog || []).map((m) => ({ id: m.id, en: m.label, tr: m.label }));
    container.appendChild(makeChipSet(chips, prefs.markets.watchlist, lang, (next) => onPrefChange('markets', { watchlist: next })));
    return;
  }

  if (cat === 'myHome') {
    const rb = rules?.bambu || {};
    const rh = rules?.humidity || {};
    const rs = rules?.homeServer || {};

    container.appendChild(el('div', 'settings-group-label', v4.ruleBambuTitle));
    const bBox = list();
    bBox.appendChild(makeRow(v4.ruleBambuStarted, makeSwitch(rb.notifyStarted !== false, (v) => onRuleChange({ bambu: { notifyStarted: v } }))));
    bBox.appendChild(makeRow(v4.ruleBambuCompleted, makeSwitch(rb.notifyCompleted !== false, (v) => onRuleChange({ bambu: { notifyCompleted: v } }))));
    bBox.appendChild(makeRow(v4.ruleBambuPaused, makeSwitch(rb.notifyPaused !== false, (v) => onRuleChange({ bambu: { notifyPaused: v } }))));
    bBox.appendChild(makeRow(v4.ruleBambuFailed, makeSwitch(rb.notifyFailed !== false, (v) => onRuleChange({ bambu: { notifyFailed: v } }))));
    bBox.appendChild(makeRow(v4.ruleBambuOffline, makeSwitch(rb.notifyOffline !== false, (v) => onRuleChange({ bambu: { notifyOffline: v, notifyOnline: v } }))));
    bBox.appendChild(makeRow(v4.ruleBambuCustomRem, makeNumInput(rb.customRemainingMin ?? '', 1, 240, (v) => onRuleChange({ bambu: { customRemainingMin: v } }))));
    container.appendChild(bBox);

    container.appendChild(el('div', 'settings-group-label', v4.ruleHumidityTitle));
    const hBox = list();
    hBox.appendChild(makeRow(v4.ruleHumWarn, makeNumInput(rh.highHumidityWarn ?? 60, 20, 95, (v) => onRuleChange({ humidity: { highHumidityWarn: v } }))));
    hBox.appendChild(makeRow(v4.ruleHumCrit, makeNumInput(rh.highHumidityCrit ?? 70, 25, 99, (v) => onRuleChange({ humidity: { highHumidityCrit: v } }))));
    hBox.appendChild(makeRow(v4.ruleHumLow, makeNumInput(rh.lowHumidityWarn ?? 30, 5, 60, (v) => onRuleChange({ humidity: { lowHumidityWarn: v } }))));
    hBox.appendChild(makeRow(v4.ruleTempHigh, makeNumInput(rh.highTempWarn ?? 28, 10, 50, (v) => onRuleChange({ humidity: { highTempWarn: v } }))));
    hBox.appendChild(makeRow(v4.ruleTempLow, makeNumInput(rh.lowTempWarn ?? 12, -10, 25, (v) => onRuleChange({ humidity: { lowTempWarn: v } }))));
    hBox.appendChild(makeRow(v4.ruleMinDur, makeNumInput(rh.minDurationMin ?? 5, 1, 60, (v) => onRuleChange({ humidity: { minDurationMin: v } }))));
    container.appendChild(hBox);

    container.appendChild(el('div', 'settings-group-label', v4.ruleServerTitle));
    const sBox = list();
    sBox.appendChild(makeRow(v4.ruleCpuTemp, makeNumInput(rs.cpuTempC ?? 80, 50, 105, (v) => onRuleChange({ homeServer: { cpuTempC: v } }))));
    sBox.appendChild(makeRow(v4.ruleDiskPct, makeNumInput(rs.diskPercent ?? 85, 50, 99, (v) => onRuleChange({ homeServer: { diskPercent: v } }))));
    sBox.appendChild(makeRow(v4.rulePiholeDown, makeSwitch(rs.notifyPiholeDown !== false, (v) => onRuleChange({ homeServer: { notifyPiholeDown: v } }))));
    sBox.appendChild(makeRow(v4.ruleInternetDown, makeSwitch(rs.notifyInternetDown !== false, (v) => onRuleChange({ homeServer: { notifyInternetDown: v } }))));
    container.appendChild(sBox);
    return;
  }

  if (cat === 'family') {
    const rf = rules?.family || {};
    const box = list();
    box.appendChild(makeRow(v4.ruleFamilyTitle, makeSwitch(rf.enabled !== false, (v) => onRuleChange({ family: { enabled: v } })), v4.ruleFamilyPrivacy));
    container.appendChild(box);
    return;
  }

  if (cat === 'notifications') {
    const box = list();
    box.appendChild(makeRow(v4.bannersEnabledLabel, makeSwitch(prefs.notifications.bannersEnabled !== false, (v) => onPrefChange('notifications', { bannersEnabled: v }))));
    box.appendChild(makeRow(v4.soundsEnabledLabel, makeSwitch(Boolean(prefs.notifications.soundsEnabled), (v) => onPrefChange('notifications', { soundsEnabled: v }))));
    container.appendChild(box);

    container.appendChild(el('div', 'settings-group-label', v4.dndTitle));
    const dBox = list();
    dBox.appendChild(makeRow(v4.dndManualToggle, makeSwitch(Boolean(prefs.dnd.manualActive), (v) => onPrefChange('dnd', { manualActive: v })), v4.dndBannerMuted));
    dBox.appendChild(makeRow(v4.dndEnable, makeSwitch(prefs.dnd.enabled !== false, (v) => onPrefChange('dnd', { enabled: v }))));
    const wdStart = el('input', 'settings-input'); wdStart.type = 'time'; wdStart.value = prefs.dnd.weekdayStart || '22:00';
    wdStart.addEventListener('change', () => onPrefChange('dnd', { weekdayStart: wdStart.value }));
    const wdEnd = el('input', 'settings-input'); wdEnd.type = 'time'; wdEnd.value = prefs.dnd.weekdayEnd || '07:00';
    wdEnd.addEventListener('change', () => onPrefChange('dnd', { weekdayEnd: wdEnd.value }));
    const wdWrap = el('div', ''); wdWrap.style.display = 'flex'; wdWrap.style.gap = '6px'; wdWrap.append(wdStart, wdEnd);
    dBox.appendChild(makeRow(v4.dndWeekday, wdWrap));
    dBox.appendChild(makeRow(v4.dndAllowCritical, makeSwitch(prefs.dnd.allowCritical !== false, (v) => onPrefChange('dnd', { allowCritical: v }))));
    dBox.appendChild(makeRow(v4.dndSuppressBanners, makeSwitch(prefs.dnd.suppressBanners !== false, (v) => onPrefChange('dnd', { suppressBanners: v }))));
    dBox.appendChild(makeRow(v4.dndSuppressSounds, makeSwitch(prefs.dnd.suppressSounds !== false, (v) => onPrefChange('dnd', { suppressSounds: v }))));
    container.appendChild(dBox);
    return;
  }

  if (cat === 'liveActivities') {
    const box = list();
    box.appendChild(makeRow(v4.liveActivityBambuLabel, makeSwitch(prefs.liveActivities.bambuEnabled !== false, (v) => onPrefChange('liveActivities', { bambuEnabled: v }))));
    box.appendChild(makeRow(v4.liveActivityHoldLabel, makeNumInput(prefs.liveActivities.completionHoldSec ?? 15, 5, 60, (v) => onPrefChange('liveActivities', { completionHoldSec: v }))));
    container.appendChild(box);
    return;
  }

  if (cat === 'displaySleep') {
    const box = list();
    box.appendChild(makeRow(d.ambientTitle, makeSwitch(prefs.displaySleep.ambientEnabled !== false, (v) => onPrefChange('displaySleep', { ambientEnabled: v })), d.ambientHint));
    box.appendChild(makeRow(d.settingSleepLabel, makeSwitch(prefs.displaySleep.sleepScheduleEnabled !== false, (v) => onPrefChange('displaySleep', { sleepScheduleEnabled: v }))));
    const wakeGrp = el('div', 'wake-duration-group');
    for (const m of [2, 5, 10, 15]) {
      const b = el('button', `wake-dur-btn${prefs.displaySleep.wakeDurationMin === m ? ' is-active' : ''}`, d.sleepMinOption(m));
      b.type = 'button';
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        onPrefChange('displaySleep', { wakeDurationMin: m });
      });
      wakeGrp.appendChild(b);
    }
    box.appendChild(makeRow(d.sleepWakeDurationLabel, wakeGrp));
    const fsBtn = el('button', 'ctrl-btn', isFullscreen ? d.fsExit : d.fsEnter);
    fsBtn.type = 'button';
    fsBtn.addEventListener('click', (e) => { e.stopPropagation(); onToggleFullscreen(); });
    box.appendChild(makeRow(d.settingScreenLabel, fsBtn));
    container.appendChild(box);
    return;
  }

  if (cat === 'literaryClock') {
    const lc = prefs.literaryClock || {};
    const actRow = el('div', 'settings-btn-row');
    const prevBtn = el('button', 'ctrl-btn is-active', v4.litPreviewBtn);
    prevBtn.type = 'button';
    prevBtn.addEventListener('click', (e) => { e.stopPropagation(); onOpenLiteraryPreview?.(); });
    const nextBtn = el('button', 'ctrl-btn', v4.litNextQuoteBtn);
    nextBtn.type = 'button';
    nextBtn.addEventListener('click', (e) => { e.stopPropagation(); onLiteraryNextQuote?.(); });
    actRow.append(prevBtn, nextBtn);
    container.appendChild(actRow);

    const box = list();
    const langSeg = el('div', 'appearance-segmented');
    for (const [m, label] of [['en', v4.litLangEn], ['tr', v4.litLangTr], ['bilingual', v4.litLangBilingual], ['alternate', v4.litLangAlternate]]) {
      const b = el('button', `appearance-btn${(lc.langMode || 'bilingual') === m ? ' is-active' : ''}`, label);
      b.type = 'button';
      b.addEventListener('click', (e) => { e.stopPropagation(); onPrefChange('literaryClock', { langMode: m }); });
      langSeg.appendChild(b);
    }
    box.appendChild(makeRow(v4.litLangModeLabel, langSeg));

    const themeSeg = el('div', 'appearance-segmented');
    for (const [th, label] of [['follow', v4.litThemeFollow], ['glass', v4.litThemeGlass], ['paper', v4.litThemePaper], ['night', v4.litThemeNight], ['library', v4.litThemeLibrary]]) {
      const b = el('button', `appearance-btn${(lc.theme || 'follow') === th ? ' is-active' : ''}`, label);
      b.type = 'button';
      b.addEventListener('click', (e) => { e.stopPropagation(); onPrefChange('literaryClock', { theme: th }); });
      themeSeg.appendChild(b);
    }
    box.appendChild(makeRow(v4.litThemeLabel, themeSeg));

    box.appendChild(makeRow(v4.litShowClockLabel, makeSwitch(lc.showClock !== false, (v) => onPrefChange('literaryClock', { showClock: v }))));
    box.appendChild(makeRow(v4.litShowDateLabel, makeSwitch(lc.showDate !== false, (v) => onPrefChange('literaryClock', { showDate: v }))));
    box.appendChild(makeRow(v4.litShowNavLabel, makeSwitch(lc.showNav !== false, (v) => onPrefChange('literaryClock', { showNav: v }))));
    box.appendChild(makeRow(v4.litShowEnvLabel, makeSwitch(lc.showEnvIndicator !== false, (v) => onPrefChange('literaryClock', { showEnvIndicator: v }))));
    box.appendChild(makeRow(v4.litAlwaysOnLabel, makeSwitch(Boolean(lc.alwaysOn), (v) => onPrefChange('literaryClock', { alwaysOn: v })), v4.litAlwaysOnHint));
    container.appendChild(box);

    container.appendChild(el('div', 'settings-group-label', v4.litScreensaverTitle));
    const sBox = list();
    sBox.appendChild(makeRow(v4.litScreensaverEnable, makeSwitch(Boolean(lc.screensaverEnabled), (v) => onPrefChange('literaryClock', { screensaverEnabled: v }))));
    const toGrp = el('div', 'wake-duration-group');
    for (const mins of [1, 3, 5, 10, 15, 30]) {
      const b = el('button', `wake-dur-btn${Number(lc.screensaverTimeoutMin ?? 5) === mins ? ' is-active' : ''}`, v4.litMinUnit(mins));
      b.type = 'button';
      b.addEventListener('click', (e) => { e.stopPropagation(); onPrefChange('literaryClock', { screensaverTimeoutMin: mins }); });
      toGrp.appendChild(b);
    }
    sBox.appendChild(makeRow(v4.litScreensaverTimeout, toGrp));
    container.appendChild(sBox);

    if (literaryMeta) {
      container.appendChild(el('div', 'settings-group-label', v4.litDbTitle));
      const info = el('div', 'info-card');
      info.appendChild(el('p', 'info-card-body', v4.litDbLine(literaryMeta)));
      const srcNote = el('p', 'info-card-body', v4.litDbSource);
      srcNote.style.marginTop = '8px';
      srcNote.style.opacity = '0.78';
      info.appendChild(srcNote);
      container.appendChild(info);
    }
    return;
  }

  if (cat === 'privacy') {
    const card = el('div', 'info-card');
    card.appendChild(el('p', 'info-card-body', v4.privacyNoteV4));
    container.appendChild(card);
    return;
  }

  if (cat === 'systemInfo') {
    const grid = el('dl', 'sysinfo-grid');
    for (const [k, v, wide] of sysInfo) {
      const cell = el('div', wide ? 'sysinfo-wide' : '');
      cell.append(el('dt', '', k), el('dd', '', v));
      grid.appendChild(cell);
    }
    container.appendChild(grid);
    container.appendChild(el('p', 'sysinfo-note', d.sysAttributionNote));
  }
}

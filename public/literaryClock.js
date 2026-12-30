export const LITERARY_CACHE_KEY = 'nottingham-literary-db-v1';
export const LITERARY_DB_URL = '/data/literary-quotes.json';

export const LITERARY_LANG_MODES = Object.freeze(['en', 'tr', 'bilingual', 'alternate']);
export const LITERARY_THEMES = Object.freeze(['follow', 'glass', 'paper', 'night', 'library']);
export const LITERARY_TIMEOUT_OPTIONS = Object.freeze([1, 3, 5, 10, 15, 30]);

export function formatLocalTimeParts(date = new Date(), timezone = 'Europe/London') {
  try {
    const fmt = new Intl.DateTimeFormat('en-GB', {
      timeZone: timezone,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      hour12: false,
    });
    const parts = fmt.formatToParts(date);
    const get = (type) => parts.find((p) => p.type === type)?.value || '';
    let hour = Number(get('hour'));
    if (hour === 24) hour = 0;
    const minute = Number(get('minute'));
    const second = Number(get('second'));
    const hh = String(hour).padStart(2, '0');
    const mm = String(minute).padStart(2, '0');
    return {
      hour,
      minute,
      second,
      timeKey: `${hh}:${mm}`,
      year: Number(get('year')),
      month: get('month'),
      day: Number(get('day')),
    };
  } catch {
    const hh = String(date.getHours()).padStart(2, '0');
    const mm = String(date.getMinutes()).padStart(2, '0');
    return {
      hour: date.getHours(),
      minute: date.getMinutes(),
      second: date.getSeconds(),
      timeKey: `${hh}:${mm}`,
      year: date.getFullYear(),
      month: '',
      day: date.getDate(),
    };
  }
}

export function msUntilNextMinute(date = new Date()) {
  const intoMin = date.getSeconds() * 1000 + date.getMilliseconds();
  const rem = 60_000 - intoMin;
  return rem < 100 ? rem + 60_000 : rem + 25;
}

export function dayOfYearIndex(date = new Date(), timezone = 'Europe/London') {
  try {
    const fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    const ymd = fmt.format(date);
    const [y, m, d] = ymd.split('-').map(Number);
    const start = Date.UTC(y, 0, 1);
    const cur = Date.UTC(y, (m || 1) - 1, d || 1);
    return Math.max(0, Math.floor((cur - start) / 86_400_000));
  } catch {
    return date.getDate();
  }
}

export function normalizeClockLangMode(mode) {
  return LITERARY_LANG_MODES.includes(mode) ? mode : 'bilingual';
}

export function normalizeClockTheme(theme) {
  return LITERARY_THEMES.includes(theme) ? theme : 'follow';
}

export function resolveEffectiveClockLang(mode = 'bilingual', minuteNumber = 0) {
  const m = normalizeClockLangMode(mode);
  if (m === 'alternate') {
    return Math.abs(Number(minuteNumber) || 0) % 2 === 0 ? 'en' : 'tr';
  }
  return m;
}

export function resolveEffectiveClockTheme(clockTheme = 'follow', appAppearance = 'glass', isNight = false) {
  const t = normalizeClockTheme(clockTheme);
  if (t !== 'follow') return t;
  if (appAppearance === 'paper' || appAppearance === 'night' || appAppearance === 'glass') {
    return appAppearance;
  }
  return isNight ? 'night' : 'glass';
}

export function selectQuoteForMinute(db, timeKey, { dayIndex = 0, offset = 0, preferLang = 'en' } = {}) {
  const list = db?.minutes?.[timeKey];
  if (Array.isArray(list) && list.length > 0) {
    let pool = list;
    if (preferLang === 'tr' || preferLang === 'bilingual') {
      const trFirst = list.filter((q) => Boolean(q.quote_tr));
      if (trFirst.length > 0) {
        pool = trFirst;
      }
    }
    const idx = ((Math.floor(dayIndex) + Math.floor(offset)) % pool.length + pool.length) % pool.length;
    const chosen = pool[idx];
    const allIdx = list.indexOf(chosen);
    return {
      quote: chosen,
      isFallback: false,
      matchCount: list.length,
      poolIndex: allIdx >= 0 ? allIdx : idx,
    };
  }

  // Fallback for uncovered minutes: genuine timeless literary quote (never claims exact minute match!)
  const fbList = Array.isArray(db?.fallback) && db.fallback.length > 0 ? db.fallback : [];
  if (fbList.length === 0) {
    return { quote: null, isFallback: true, matchCount: 0, poolIndex: 0 };
  }
  const minuteHash = /^\d{2}:\d{2}$/.test(String(timeKey))
    ? Number(timeKey.slice(0, 2)) * 60 + Number(timeKey.slice(3, 5))
    : 0;
  const idx = ((minuteHash + Math.floor(dayIndex) + Math.floor(offset)) % fbList.length + fbList.length) % fbList.length;
  return {
    quote: fbList[idx],
    isFallback: true,
    matchCount: fbList.length,
    poolIndex: idx,
  };
}

/**
 * Splits a quotation cleanly into text segments so we can highlight the
 * time expression using safe DOM nodes (ZERO innerHTML injection!).
 */
export function splitQuoteByTimeExpression(text, expr, locale = 'en') {
  const src = String(text || '');
  const needle = String(expr || '').trim();
  if (!src || !needle) return [{ text: src, match: false }];

  const lowerSrc = locale === 'tr' ? src.toLocaleLowerCase('tr-TR') : src.toLowerCase();
  const lowerNeedle = locale === 'tr' ? needle.toLocaleLowerCase('tr-TR') : needle.toLowerCase();
  const idx = lowerSrc.indexOf(lowerNeedle);
  if (idx < 0) return [{ text: src, match: false }];

  const segments = [];
  if (idx > 0) segments.push({ text: src.slice(0, idx), match: false });
  segments.push({ text: src.slice(idx, idx + needle.length), match: true });
  if (idx + needle.length < src.length) segments.push({ text: src.slice(idx + needle.length), match: false });
  return segments;
}

/**
 * Automatic fluid font sizing (in px) so quotes fit comfortably without
 * clipping or scrolling across 853x533, 533x853, 1024x600, 1280x800, 1920x1200.
 */
export function computeQuoteFontPx({
  charCount = 80,
  isBilingual = false,
  viewportWidth = 1024,
  viewportHeight = 600,
} = {}) {
  const isPortrait = viewportHeight > viewportWidth;
  const minDim = Math.min(viewportWidth, viewportHeight);
  const scale = Math.max(0.76, Math.min(1.45, minDim / 560));

  let base;
  if (charCount <= 70) base = 42;
  else if (charCount <= 120) base = 36;
  else if (charCount <= 190) base = 30;
  else if (charCount <= 280) base = 25;
  else if (charCount <= 400) base = 21;
  else if (charCount <= 550) base = 18;
  else base = 15.5;

  if (isBilingual) base *= isPortrait ? 0.84 : 0.80;
  if (isPortrait) base *= 0.96;

  const px = Math.round(base * scale * 10) / 10;
  return Math.max(isBilingual ? 14.5 : 16, Math.min(isBilingual ? 44 : 58, px));
}

export function shouldActivateScreensaver({
  enabled = false,
  timeoutMin = 5,
  idleMs = 0,
  activeTab = 'home',
  hasOpenSheet = false,
  isSleeping = false,
  isMediaPlaying = false,
  hasBreaking = false,
} = {}) {
  if (!enabled) return false;
  if (activeTab === 'literary') return false;
  if (hasOpenSheet || isSleeping || isMediaPlaying || hasBreaking) return false;
  const validTimeout = LITERARY_TIMEOUT_OPTIONS.includes(Number(timeoutMin)) ? Number(timeoutMin) : 5;
  return idleMs >= validTimeout * 60_000;
}

/**
 * Loads the literary quotes database once and caches it locally via Cache API
 * so the Literary Clock continues operating 100% offline after first load.
 */
export async function loadLiteraryDatabase(url = LITERARY_DB_URL) {
  const hasCaches = typeof globalThis.caches !== 'undefined' && typeof globalThis.caches?.open === 'function';
  let cache = null;
  if (hasCaches) {
    try {
      cache = await globalThis.caches.open(LITERARY_CACHE_KEY);
    } catch {}
  }

  try {
    const res = await fetch(url, { cache: 'default' });
    if (res.ok) {
      if (cache) {
        try { await cache.put(url, res.clone()); } catch {}
      }
      return await res.json();
    }
  } catch {}

  if (cache) {
    try {
      const cached = await cache.match(url);
      if (cached && cached.ok) {
        return await cached.json();
      }
    } catch {}
  }

  return null;
}

const EN_NUMS = [
  'midnight', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine',
  'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen',
  'eighteen', 'nineteen', 'twenty', 'twenty-one', 'twenty-two', 'twenty-three',
  'twenty-four', 'twenty-five', 'twenty-six', 'twenty-seven', 'twenty-eight', 'twenty-nine',
];

const TR_ONES = ['', 'bir', 'iki', 'üç', 'dört', 'beş', 'altı', 'yedi', 'sekiz', 'dokuz'];
const TR_TENS = ['', 'on', 'yirmi', 'otuz', 'kırk', 'elli'];
const TR_HOUR_NOM = ['gece yarısı', 'bir', 'iki', 'üç', 'dört', 'beş', 'altı', 'yedi', 'sekiz', 'dokuz', 'on', 'on bir', 'on iki'];
const TR_HOUR_ACC = ['gece yarısını', 'biri', 'ikiyi', 'üçü', 'dördü', 'beşi', 'altıyı', 'yediyi', 'sekizi', 'dokuzu', 'onu', 'on biri', 'on ikiyi'];
const TR_HOUR_DAT = ['gece yarısına', 'bire', 'ikiye', 'üçe', 'dörde', 'beşe', 'altıya', 'yediye', 'sekize', 'dokuza', 'ona', 'on bire', 'on ikiye'];

function trNumberWord(n) {
  if (n <= 0) return '';
  const t = Math.floor(n / 10);
  const o = n % 10;
  return [TR_TENS[t], TR_ONES[o]].filter(Boolean).join(' ');
}

function enHourWord(h24) {
  const h = ((h24 % 24) + 24) % 24;
  if (h === 0) return 'midnight';
  if (h === 12) return 'noon';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return EN_NUMS[h12];
}

function trHourIndex(h24) {
  const h = ((h24 % 24) + 24) % 24;
  if (h === 0) return 0; // gece yarısı
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return h12;
}

/**
 * Generates an accurate, natural spoken-time sentence for any minute of the day
 * in English or Turkish (with exact Turkish vowel harmony), with NO author attribution.
 */
export function formatNaturalTimeSentence(timeKey, lang = 'en') {
  const m = String(timeKey || '').match(/^(\d{2}):(\d{2})$/);
  const hh = m ? Number(m[1]) : 0;
  const mm = m ? Number(m[2]) : 0;

  if (lang === 'tr') {
    const curIdx = trHourIndex(hh);
    const nextIdx = trHourIndex(hh + 1);
    if (mm === 0) {
      if (curIdx === 0) return { text: 'Saat gece yarısı.', timeExpression: 'gece yarısı' };
      const expr = `tam ${TR_HOUR_NOM[curIdx]}`;
      return { text: `Saat ${expr}.`, timeExpression: expr };
    }
    if (mm === 15) {
      const expr = `${TR_HOUR_ACC[curIdx]} çeyrek geçiyor`;
      return { text: `Saat ${expr}.`, timeExpression: expr };
    }
    if (mm === 30) {
      const expr = curIdx === 0 ? 'gece yarısını yarım saat geçiyor' : `${TR_HOUR_NOM[curIdx]} buçuk`;
      return { text: `Saat ${expr}.`, timeExpression: expr };
    }
    if (mm === 45) {
      const expr = `${TR_HOUR_DAT[nextIdx]} çeyrek var`;
      return { text: `Saat ${expr}.`, timeExpression: expr };
    }
    if (mm < 30) {
      const mWord = trNumberWord(mm);
      const expr = `${TR_HOUR_ACC[curIdx]} ${mWord} dakika geçiyor`;
      return { text: `Saat ${expr}.`, timeExpression: expr };
    }
    const rem = 60 - mm;
    const mWord = trNumberWord(rem);
    const expr = `${TR_HOUR_DAT[nextIdx]} ${mWord} dakika var`;
    return { text: `Saat ${expr}.`, timeExpression: expr };
  }

  // English
  const curWord = enHourWord(hh);
  const nextWord = enHourWord(hh + 1);
  if (mm === 0) {
    const expr = curWord === 'midnight' || curWord === 'noon' ? curWord : `${curWord} o’clock`;
    return { text: `It is ${expr}.`, timeExpression: expr };
  }
  if (mm === 15) {
    const expr = `quarter past ${curWord}`;
    return { text: `It is ${expr}.`, timeExpression: expr };
  }
  if (mm === 30) {
    const expr = `half past ${curWord}`;
    return { text: `It is ${expr}.`, timeExpression: expr };
  }
  if (mm === 45) {
    const expr = `quarter to ${nextWord}`;
    return { text: `It is ${expr}.`, timeExpression: expr };
  }
  if (mm < 30) {
    const unit = mm === 1 ? 'minute' : 'minutes';
    const expr = `${EN_NUMS[mm]} ${unit} past ${curWord}`;
    return { text: `It is ${expr}.`, timeExpression: expr };
  }
  const rem = 60 - mm;
  const unit = rem === 1 ? 'minute' : 'minutes';
  const expr = `${EN_NUMS[rem]} ${unit} to ${nextWord}`;
  return { text: `It is ${expr}.`, timeExpression: expr };
}

/**
 * Selects a short, elegant literary quotation for the Home screen in strictly
 * one language (matching the main app language). Prefers concise quotes while
 * rotating eligible quotes across different days. Falls back to a natural
 * spoken-time sentence with NO author attribution for uncovered minutes.
 */
export function selectHomeQuoteForMinute(db, timeKey, { lang = 'en', dayIndex = 0 } = {}) {
  const targetLang = lang === 'tr' ? 'tr' : 'en';
  const list = db?.minutes?.[timeKey];

  if (Array.isArray(list) && list.length > 0) {
    const withText = list
      .map((q) => {
        const useTr = targetLang === 'tr' && Boolean(q.quote_tr);
        const text = (useTr ? q.quote_tr : q.quote_en || '').replace(/\s*\n\s*/g, ' ').trim();
        const timeExpression = useTr ? (q.time_expression_tr || '') : (q.time_expression_en || '');
        return { q, useTr, text, timeExpression, len: text.length };
      })
      .filter((x) => x.len > 0);

    if (withText.length > 0) {
      const preferredLangList = targetLang === 'tr'
        ? withText.filter((x) => x.useTr)
        : withText;
      const pool = preferredLangList.length > 0 ? preferredLangList : withText;

      // Prefer concise, elegant quotes for the Home screen
      const short145 = pool.filter((x) => x.len <= 145);
      const short210 = pool.filter((x) => x.len <= 210);
      let eligible;
      if (short145.length > 0) {
        eligible = short145;
      } else if (short210.length > 0) {
        eligible = short210;
      } else {
        const minLen = Math.min(...pool.map((x) => x.len));
        eligible = pool.filter((x) => x.len <= minLen + 35);
      }

      const idx = ((Math.floor(dayIndex) % eligible.length) + eligible.length) % eligible.length;
      const picked = eligible[idx];
      return {
        isFallback: false,
        lang: picked.useTr ? 'tr' : 'en',
        text: picked.text,
        timeExpression: picked.timeExpression,
        author: picked.q.author || '',
        book: picked.q.book_en || '',
        bookTr: picked.q.book_tr || '',
        year: picked.q.year ?? null,
        quote: picked.q,
      };
    }
  }

  const nat = formatNaturalTimeSentence(timeKey, targetLang);
  return {
    isFallback: true,
    lang: targetLang,
    text: nat.text,
    timeExpression: nat.timeExpression,
    author: null,
    book: null,
    bookTr: null,
    year: null,
    quote: null,
  };
}

/**
 * Fluid Literata serif font sizing for the Home screen editorial quotation,
 * keeping quotes legible and preventing overlap with clock or weather widgets.
 */
export function computeHomeQuoteFontPx({
  charCount = 80,
  viewportWidth = 1024,
  viewportHeight = 600,
} = {}) {
  const isPortrait = viewportHeight > viewportWidth;
  const compact = viewportWidth <= 900 || viewportHeight <= 560;

  let base;
  if (charCount <= 65) base = 20;
  else if (charCount <= 115) base = 17.5;
  else if (charCount <= 165) base = 15.5;
  else if (charCount <= 240) base = 14;
  else base = 13;

  if (compact && !isPortrait) base -= 1.2;
  if (isPortrait) base += 0.5;
  return Math.max(12.5, Math.min(21, Math.round(base * 10) / 10));
}

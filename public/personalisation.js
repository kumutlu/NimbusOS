export const WORLD_COUNTRIES = Object.freeze([
  { id: 'gb', en: 'United Kingdom', tr: 'Birleşik Krallık' },
  { id: 'tr', en: 'Türkiye', tr: 'Türkiye' },
  { id: 'us', en: 'United States', tr: 'ABD' },
  { id: 'de', en: 'Germany', tr: 'Almanya' },
  { id: 'fr', en: 'France', tr: 'Fransa' },
  { id: 'europe', en: 'Europe', tr: 'Avrupa' },
  { id: 'middle-east', en: 'Middle East', tr: 'Orta Doğu' },
  { id: 'asia', en: 'Asia', tr: 'Asya' },
  { id: 'world', en: 'Worldwide', tr: 'Dünya' },
]);

export const WORLD_TOPICS = Object.freeze([
  { id: 'world', en: 'World', tr: 'Dünya' },
  { id: 'politics', en: 'Politics', tr: 'Siyaset' },
  { id: 'economy', en: 'Economy', tr: 'Ekonomi' },
  { id: 'business', en: 'Business', tr: 'İş Dünyası' },
  { id: 'science', en: 'Science', tr: 'Bilim' },
  { id: 'space', en: 'Space', tr: 'Uzay' },
  { id: 'environment', en: 'Environment', tr: 'Çevre' },
  { id: 'health', en: 'Health', tr: 'Sağlık' },
  { id: 'education', en: 'Education', tr: 'Eğitim' },
  { id: 'sports', en: 'Sports', tr: 'Spor' },
  { id: 'culture', en: 'Culture', tr: 'Kültür' },
  { id: 'automotive', en: 'Automotive', tr: 'Otomotiv' },
  { id: 'local', en: 'Local News', tr: 'Yerel Haber' },
  { id: 'relations', en: 'International', tr: 'Uluslararası' },
]);

export const TECH_INTERESTS = Object.freeze([
  { id: 'ai', en: 'Artificial Intelligence', tr: 'Yapay Zekâ' },
  { id: 'openai', en: 'OpenAI', tr: 'OpenAI' },
  { id: 'anthropic', en: 'Anthropic', tr: 'Anthropic' },
  { id: 'deepmind', en: 'Google DeepMind', tr: 'Google DeepMind' },
  { id: 'apple', en: 'Apple', tr: 'Apple' },
  { id: 'microsoft', en: 'Microsoft', tr: 'Microsoft' },
  { id: 'robotics', en: 'Robotics', tr: 'Robotik' },
  { id: 'humanoid', en: 'Humanoid Robots', tr: 'İnsansı Robotlar' },
  { id: 'space', en: 'Space Tech', tr: 'Uzay Teknolojisi' },
  { id: '3dprinting', en: '3D Printing', tr: '3B Baskı' },
  { id: 'bambulab', en: 'Bambu Lab', tr: 'Bambu Lab' },
  { id: 'smarthome', en: 'Smart Home', tr: 'Akıllı Ev' },
  { id: 'homeassistant', en: 'Home Assistant', tr: 'Home Assistant' },
  { id: 'iot', en: 'IoT', tr: 'IoT' },
  { id: 'bms', en: 'Building Management', tr: 'Bina Yönetim Sistemleri' },
  { id: 'cybersecurity', en: 'Cybersecurity', tr: 'Siber Güvenlik' },
  { id: 'software', en: 'Software Dev', tr: 'Yazılım Geliştirme' },
  { id: 'electronics', en: 'Consumer Tech', tr: 'Tüketici Elektroniği' },
  { id: 'ev', en: 'Electric Vehicles', tr: 'Elektrikli Araçlar' },
  { id: 'automotive', en: 'Auto Tech', tr: 'Otomotiv Teknolojisi' },
  { id: 'startups', en: 'Startups', tr: 'Girişimler' },
  { id: 'semiconductors', en: 'Semiconductors', tr: 'Yarı İletkenler' },
  { id: 'energy', en: 'Renewable Energy', tr: 'Yenilenebilir Enerji' },
]);

function matchesTechInterest(item, interestId) {
  const topics = Array.isArray(item.topics) ? item.topics : [];
  if (topics.includes(interestId)) return true;
  const text = `${item.title || ''} ${item.description || ''}`.toLowerCase();
  if (interestId === 'humanoid') return /humanoid|insansı/i.test(text);
  if (interestId === 'bambulab') return /bambu\s*lab/i.test(text);
  if (interestId === 'homeassistant') return /home\s+assistant/i.test(text);
  if (interestId === 'electronics') return /phone|laptop|tablet|watch|camera|headphone|telefon|bilgisayar/i.test(text);
  return false;
}

export function filterAndRankWorldNews(items, prefs = {}) {
  const list = Array.isArray(items) ? [...items] : [];
  const viewMode = prefs.viewMode || 'for_you';
  const langPref = prefs.languages || 'both';
  const disabled = new Set(Array.isArray(prefs.disabledSources) ? prefs.disabledSources : []);
  const selectedCountries = new Set(Array.isArray(prefs.countries) ? prefs.countries : []);
  const selectedTopics = new Set(Array.isArray(prefs.topics) ? prefs.topics : []);

  let filtered = list.filter((it) => !it.sourceId || !disabled.has(it.sourceId));
  if (langPref === 'en' || langPref === 'tr') {
    filtered = filtered.filter((it) => it.lang === langPref);
  }

  if (viewMode === 'latest') {
    return filtered.sort((a, b) => (Date.parse(b.publishedAt || '') || 0) - (Date.parse(a.publishedAt || '') || 0));
  }

  const scored = filtered.map((it) => {
    const ts = Date.parse(it.publishedAt || '') || 0;
    let bonus = 0;
    const countries = Array.isArray(it.countries) ? it.countries : [];
    const topics = Array.isArray(it.topics) ? it.topics : [];
    const countryMatch = countries.some((c) => selectedCountries.has(c));
    const topicMatch = topics.some((tp) => selectedTopics.has(tp));
    if (countryMatch) bonus += 4 * 3600_000;
    if (topicMatch) bonus += 5 * 3600_000;
    return { it, score: ts + bonus, matchesFollow: countryMatch || topicMatch };
  });

  if (viewMode === 'following') {
    return scored
      .filter((s) => s.matchesFollow)
      .sort((a, b) => b.score - a.score)
      .map((s) => s.it);
  }

  return scored.sort((a, b) => b.score - a.score).map((s) => s.it);
}

export function filterAndRankTechNews(items, prefs = {}) {
  const list = Array.isArray(items) ? [...items] : [];
  const viewMode = prefs.viewMode || 'for_you';
  const disabled = new Set(Array.isArray(prefs.disabledSources) ? prefs.disabledSources : []);
  const favs = new Set(Array.isArray(prefs.favouriteSources) ? prefs.favouriteSources : []);
  const interests = Array.isArray(prefs.interests) ? prefs.interests : [];

  let filtered = list.filter((it) => !it.sourceId || !disabled.has(it.sourceId));
  if (prefs.aiOnly) {
    filtered = filtered.filter((it) => Boolean(it.isAi));
  }

  if (viewMode === 'latest') {
    // Latest never hides unrelated articles (only respects disabledSources & aiOnly switch)
    return filtered.sort((a, b) => (Date.parse(b.publishedAt || '') || 0) - (Date.parse(a.publishedAt || '') || 0));
  }

  const scored = filtered.map((it) => {
    const ts = Date.parse(it.publishedAt || '') || 0;
    let bonus = 0;
    if (it.sourceId && favs.has(it.sourceId)) bonus += 3 * 3600_000;
    for (const id of interests) {
      if (matchesTechInterest(it, id)) {
        bonus += 4 * 3600_000;
        break;
      }
    }
    return { it, score: ts + bonus };
  });

  return scored.sort((a, b) => b.score - a.score).map((s) => s.it);
}

function newsDedupeKey(item) {
  const rawUrl = typeof item?.url === 'string' ? item.url.trim() : (typeof item?.link === 'string' ? item.link.trim() : '');
  if (rawUrl) {
    try {
      const u = new URL(rawUrl);
      u.hash = '';
      for (const p of [...u.searchParams.keys()]) {
        if (/^(utm_|fbclid|gclid|ocid|smid|cmpid)/i.test(p)) u.searchParams.delete(p);
      }
      return `u:${u.hostname.replace(/^www\./, '').toLowerCase()}${u.pathname.replace(/\/+$/, '')}${u.search}`;
    } catch {
      return `u:${rawUrl.toLowerCase()}`;
    }
  }
  const title = String(item?.title || '').toLowerCase().replace(/[^a-z0-9çğıöşü]+/gi, ' ').trim();
  return title ? `t:${title}` : '';
}

export function mergeNewsFeeds(worldItems = [], techItems = []) {
  const byKey = new Map();
  const out = [];

  const push = (item, section) => {
    if (!item || typeof item !== 'object') return;
    const key = newsDedupeKey(item);
    if (key && byKey.has(key)) {
      const existing = byKey.get(key);
      if (item.isAi) existing.isAi = true;
      if (!existing.imageUrl && item.imageUrl) existing.imageUrl = item.imageUrl;
      if (!existing.description && item.description) existing.description = item.description;
      return;
    }
    const tagged = { ...item, feedSection: item.feedSection || section };
    if (key) byKey.set(key, tagged);
    out.push(tagged);
  };

  for (const w of (Array.isArray(worldItems) ? worldItems : [])) push(w, 'world');
  for (const tc of (Array.isArray(techItems) ? techItems : [])) push(tc, 'tech');

  out.sort((a, b) => (Date.parse(b.publishedAt || '') || 0) - (Date.parse(a.publishedAt || '') || 0));
  return out;
}

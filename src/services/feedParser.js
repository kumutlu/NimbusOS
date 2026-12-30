const NAMED_ENTITIES = new Map([
  ['amp', '&'],
  ['lt', '<'],
  ['gt', '>'],
  ['quot', '"'],
  ['apos', "'"],
  ['nbsp', ' '],
  ['ndash', '–'],
  ['mdash', '—'],
  ['hellip', '…'],
  ['lsquo', '‘'],
  ['rsquo', '’'],
  ['ldquo', '“'],
  ['rdquo', '”'],
]);

const TRACKING_PARAMS = new Set([
  'at_medium',
  'at_campaign',
  'ocid',
  'ref',
  'fbclid',
  'gclid',
  'igshid',
  'mc_cid',
  'mc_eid',
]);

function decodeEntitiesOnce(text) {
  return text
    .replace(/&#x([0-9a-fA-F]+);/g, (full, hex) => {
      const code = Number.parseInt(hex, 16);
      if (!Number.isFinite(code) || code < 0x20 || code > 0x10ffff) return ' ';
      return String.fromCodePoint(code);
    })
    .replace(/&#([0-9]+);/g, (full, dec) => {
      const code = Number.parseInt(dec, 10);
      if (!Number.isFinite(code) || code < 0x20 || code > 0x10ffff) return ' ';
      return String.fromCodePoint(code);
    })
    .replace(/&([a-zA-Z]+);/g, (full, name) => NAMED_ENTITIES.get(name.toLowerCase()) ?? full);
}

function stripTagsAndScripts(text) {
  return text
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]*>/g, ' ');
}

export function sanitizePlainText(raw, maxLen = 0) {
  if (typeof raw !== 'string') return '';

  let text = raw.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
  // İki aşamaya kadar güvenli entity çözümü ve etiket temizliği
  for (let i = 0; i < 2; i++) {
    const prev = text;
    text = stripTagsAndScripts(decodeEntitiesOnce(stripTagsAndScripts(text)));
    if (text === prev) break;
  }

  // Olası kalan ham açı parantezlerini güvenli biçimde temizle
  text = text.replace(/[<>]/g, '').replace(/\s+/g, ' ').trim();

  if (maxLen > 0 && text.length > maxLen) {
    const sliced = text.slice(0, maxLen - 1);
    const lastSpace = sliced.lastIndexOf(' ');
    const cut = lastSpace > maxLen * 0.6 ? sliced.slice(0, lastSpace) : sliced;
    return `${cut.replace(/[.,;:\-–—]+$/, '').trim()}…`;
  }
  return text;
}

export function sanitizeHttpUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').trim();
  if (!trimmed) return null;
  const unescaped = decodeEntitiesOnce(trimmed).trim();
  try {
    const parsed = new URL(unescaped);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function sanitizeSafeImageUrl(rawUrl) {
  const safe = sanitizeHttpUrl(rawUrl);
  if (!safe) return null;
  try {
    const parsed = new URL(safe);
    if (parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    if (!host || !host.includes('.') || host === 'localhost') return null;
    if (/^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(host)) return null;
    if (/^172\.(1[6-9]|2\d|3[01])\./.test(host)) return null;
    if (host.endsWith('.local') || host.endsWith('.ts.net')) return null;
    const pathAndQuery = `${parsed.pathname}${parsed.search}`.toLowerCase();
    if (/\.svg(?:$|[?#])/.test(parsed.pathname.toLowerCase())) return null;
    if (/(1x1|pixel|spacer|blank\.gif|doubleclick|scorecardresearch|gravatar|feedburner)/.test(`${host}${pathAndQuery}`)) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function extractTagAttrUrl(block, tagName, attrName = 'url', filterFn = null) {
  const re = new RegExp(`<${tagName}\\b([^>]*?)(?:\\/?>)`, 'gi');
  let match;
  while ((match = re.exec(block)) !== null) {
    const attrs = match[1] || '';
    if (filterFn && !filterFn(attrs)) continue;
    const attrRe = new RegExp(`\\b${attrName}\\s*=\\s*["']([^"']+)["']`, 'i');
    const am = attrs.match(attrRe);
    if (!am || !am[1]) continue;
    const safe = sanitizeSafeImageUrl(am[1]);
    if (safe) return safe;
  }
  return null;
}

export function extractFeedImageUrl(block, rawDesc = '') {
  if (typeof block !== 'string') return null;
  const mediaContent = extractTagAttrUrl(block, 'media:content', 'url', (attrs) => {
    const med = attrs.match(/\bmedium\s*=\s*["']([^"']+)["']/i);
    if (med && med[1].toLowerCase() !== 'image') return false;
    const typ = attrs.match(/\btype\s*=\s*["']([^"']+)["']/i);
    if (typ && !typ[1].toLowerCase().startsWith('image/')) return false;
    return true;
  });
  if (mediaContent) return mediaContent;

  const mediaThumb = extractTagAttrUrl(block, 'media:thumbnail', 'url');
  if (mediaThumb) return mediaThumb;

  const enclosure = extractTagAttrUrl(block, 'enclosure', 'url', (attrs) => {
    const typ = attrs.match(/\btype\s*=\s*["']([^"']+)["']/i);
    return Boolean(typ && typ[1].toLowerCase().startsWith('image/'));
  });
  if (enclosure) return enclosure;

  if (typeof rawDesc === 'string' && rawDesc) {
    const unescaped = decodeEntitiesOnce(rawDesc.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1'));
    const img = extractTagAttrUrl(unescaped, 'img', 'src');
    if (img) return img;
  }
  return null;
}

export function canonicalUrlKey(validUrl) {
  if (typeof validUrl !== 'string' || !validUrl) return '';
  try {
    const parsed = new URL(validUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    parsed.hash = '';
    for (const key of [...parsed.searchParams.keys()]) {
      const lower = key.toLowerCase();
      if (lower.startsWith('utm_') || TRACKING_PARAMS.has(lower)) {
        parsed.searchParams.delete(key);
      }
    }
    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    const search = parsed.searchParams.toString();
    return `${parsed.host.toLowerCase()}${cleanPath}${search ? `?${search}` : ''}`;
  } catch {
    return '';
  }
}

function extractFirstTagRaw(block, tagNames) {
  for (const tag of tagNames) {
    const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i');
    const match = block.match(re);
    if (match && match[1]) return match[1];
  }
  return '';
}

function extractAtomLink(block) {
  const linkRe = /<link\b([^>]*?)(?:\/>|>([\s\S]*?)<\/link>)/gi;
  let fallback = '';
  let match;
  while ((match = linkRe.exec(block)) !== null) {
    const attrs = match[1] || '';
    const inner = (match[2] || '').trim();
    const hrefMatch = attrs.match(/\bhref\s*=\s*["']([^"']+)["']/i);
    const relMatch = attrs.match(/\brel\s*=\s*["']([^"']+)["']/i);
    const rel = relMatch ? relMatch[1].toLowerCase() : 'alternate';
    const candidate = hrefMatch ? hrefMatch[1] : inner;
    if (!candidate) continue;
    if (rel === 'alternate' || !relMatch) return candidate;
    if (!fallback && rel !== 'self') fallback = candidate;
  }
  return fallback;
}

function extractCategories(block) {
  const cats = [];
  const tagRe = /<category\b([^>]*?)(?:\/>|>([\s\S]*?)<\/category>)/gi;
  let match;
  while ((match = tagRe.exec(block)) !== null) {
    const attrs = match[1] || '';
    const inner = match[2] || '';
    const termMatch = attrs.match(/\bterm\s*=\s*["']([^"']+)["']/i);
    const val = sanitizePlainText(termMatch ? termMatch[1] : inner, 60);
    if (val) cats.push(val);
  }
  return cats;
}

function parseEntryBlock(block, feedMeta, isAtom) {
  const title = sanitizePlainText(extractFirstTagRaw(block, ['title']), 180);
  if (!title) return null;

  const rawDesc = isAtom
    ? extractFirstTagRaw(block, ['summary', 'content'])
    : extractFirstTagRaw(block, ['description', 'content:encoded']);
  const description = sanitizePlainText(rawDesc, 260);

  const rawLink = isAtom
    ? extractAtomLink(block)
    : extractFirstTagRaw(block, ['link']) || extractAtomLink(block);
  const url = sanitizeHttpUrl(rawLink);

  const rawGuid = isAtom
    ? extractFirstTagRaw(block, ['id'])
    : extractFirstTagRaw(block, ['guid']);
  const guid = sanitizePlainText(rawGuid, 240);

  const rawDate = sanitizePlainText(
    extractFirstTagRaw(block, isAtom ? ['published', 'updated'] : ['pubDate', 'dc:date', 'published', 'updated']),
    80
  );
  const parsedDate = rawDate ? Date.parse(rawDate) : Number.NaN;
  const pubTimeMs = Number.isFinite(parsedDate) ? parsedDate : null;
  const publishedAt = pubTimeMs !== null ? new Date(pubTimeMs).toISOString() : null;
  const imageUrl = extractFeedImageUrl(block, rawDesc);

  return {
    title,
    description,
    url,
    guid,
    publishedAt,
    pubTimeMs,
    imageUrl,
    categories: extractCategories(block),
    source: feedMeta?.name || 'Kaynak',
    lang: feedMeta?.lang || 'en',
    defaultAi: Boolean(feedMeta?.defaultAi),
  };
}

export function parseFeedEntries(xml, feedMeta = {}) {
  if (typeof xml !== 'string' || !xml.trim()) return [];

  const entries = [];
  const rssItemRe = /<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi;
  let match;
  while ((match = rssItemRe.exec(xml)) !== null) {
    const parsed = parseEntryBlock(match[1], feedMeta, false);
    if (parsed) entries.push(parsed);
  }
  if (entries.length > 0) return entries;

  const atomEntryRe = /<entry(?:\s[^>]*)?>([\s\S]*?)<\/entry>/gi;
  while ((match = atomEntryRe.exec(xml)) !== null) {
    const parsed = parseEntryBlock(match[1], feedMeta, true);
    if (parsed) entries.push(parsed);
  }
  return entries;
}

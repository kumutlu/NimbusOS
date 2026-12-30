import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { MEDIA_CACHE_DIR, TIMINGS, URLS, USER_AGENT } from '../config.js';

const NASA_QUERIES = [
  'james webb nebula',
  'hubble galaxy',
  'aurora earth space',
  'saturn rings cassini',
];

const WIKIMEDIA_CATEGORIES = [
  'Category:Featured_pictures_of_landscapes',
  'Category:Featured_pictures_of_mountains',
  'Category:Featured_pictures_of_aurorae',
];

const NASA_EXCLUDE_RE =
  /\b(press|briefing|logo|infographic|diagram|chart|poster|illustration|artist|map|selfie|portrait|conference|team|patch|flag|signature|model)\b/i;

const SAFE_ID_RE = /^[a-z0-9_-]{4,40}$/;

export function isValidMediaId(id) {
  return typeof id === 'string' && SAFE_ID_RE.test(id);
}

export function isGoodAspectRatio(width, height) {
  if (
    typeof width !== 'number' ||
    typeof height !== 'number' ||
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width < 800 ||
    height < 450
  ) {
    return false;
  }
  const ratio = width / height;
  return ratio >= 1.1 && ratio <= 2.1;
}

function makeSafeId(prefix, uniqueKey) {
  const hash = crypto.createHash('sha1').update(uniqueKey).digest('hex').slice(0, 14);
  return `${prefix}_${hash}`;
}

function cleanText(raw, maxLen = 120) {
  if (typeof raw !== 'string') return '';
  const cleaned = raw
    .replace(/<[^>]+>/g, ' ')
    .replace(/^File:/i, '')
    .replace(/\.(jpe?g|png)$/i, '')
    .replace(/_/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, maxLen - 1).trim()}…`;
}

export function parseNasaItems(json) {
  const rawItems = json?.collection?.items;
  if (!Array.isArray(rawItems)) return [];

  const results = [];
  const seenUrls = new Set();

  for (const entry of rawItems) {
    const meta = Array.isArray(entry?.data) ? entry.data[0] : null;
    const links = Array.isArray(entry?.links) ? entry.links : [];
    const imgLink = links.find(
      (l) => l && typeof l.href === 'string' && /\.(jpe?g|png)(\?|$)/i.test(l.href)
    );
    if (!meta || !imgLink) continue;

    const title = cleanText(meta.title || '', 110);
    if (!title || NASA_EXCLUDE_RE.test(title)) continue;
    if (seenUrls.has(imgLink.href)) continue;
    seenUrls.add(imgLink.href);

    const credit = cleanText(meta.center || meta.photographer || 'NASA', 48) || 'NASA';
    const id = makeSafeId('nasa', meta.nasa_id || imgLink.href);

    results.push({
      id,
      category: 'Uzay',
      title,
      credit,
      source: 'NASA',
      remoteUrl: imgLink.href,
      proxyUrl: `/api/media/image/${id}`,
    });
  }
  return results;
}

export function parseWikimediaItems(json) {
  const pages = json?.query?.pages;
  if (!pages || typeof pages !== 'object') return [];

  const results = [];
  for (const page of Object.values(pages)) {
    const info = Array.isArray(page?.imageinfo) ? page.imageinfo[0] : null;
    if (!info) continue;

    const mime = String(info.mime || '');
    if (mime && !/^image\/(jpeg|png)$/i.test(mime)) continue;
    if (!isGoodAspectRatio(info.width, info.height)) continue;

    const remoteUrl = info.thumburl || info.url;
    if (typeof remoteUrl !== 'string' || !remoteUrl.startsWith('https://')) continue;

    const title = cleanText(page.title || '', 100);
    if (!title) continue;

    const artistRaw = info.extmetadata?.Artist?.value || '';
    const artist = cleanText(artistRaw, 48) || 'Wikimedia Commons';
    const id = makeSafeId('wiki', page.title || remoteUrl);

    results.push({
      id,
      category: 'Doğa',
      title,
      credit: artist,
      source: 'Wikimedia Commons',
      remoteUrl,
      proxyUrl: `/api/media/image/${id}`,
    });
  }
  return results;
}

export function interleaveMedia(spaceItems, natureItems, limit = 28) {
  const out = [];
  const maxLen = Math.max(spaceItems.length, natureItems.length);
  for (let i = 0; i < maxLen && out.length < limit; i++) {
    if (i < natureItems.length) out.push(natureItems[i]);
    if (out.length < limit && i < spaceItems.length) out.push(spaceItems[i]);
  }
  return out;
}

function dedupeById(items) {
  const seen = new Set();
  const out = [];
  for (const item of items) {
    if (!item?.id || seen.has(item.id)) continue;
    seen.add(item.id);
    out.push(item);
  }
  return out;
}

async function fetchJson(url, fetchImpl, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/json',
      },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

export function createMediaService(options = {}) {
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const nowFn = options.nowFn || (() => Date.now());
  const refreshMs = options.refreshMs ?? TIMINGS.mediaRefreshMs;
  const timeoutMs = options.timeoutMs ?? TIMINGS.fetchTimeoutMs;
  const cacheDir = options.cacheDir || MEDIA_CACHE_DIR;
  const manifestPath = path.join(cacheDir, 'manifest.json');

  let items = [];
  let itemsById = new Map();
  let lastUpdatedAt = null;
  let lastAttemptMs = 0;
  let status = 'offline';
  let inFlight = null;
  let loadedFromDisk = false;

  async function ensureCacheDir() {
    await fs.mkdir(cacheDir, { recursive: true });
  }

  async function loadManifestFromDisk() {
    if (loadedFromDisk) return;
    loadedFromDisk = true;
    try {
      const raw = await fs.readFile(manifestPath, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed?.items) && parsed.items.length > 0) {
        items = parsed.items.filter((i) => isValidMediaId(i.id));
        itemsById = new Map(items.map((i) => [i.id, i]));
        lastUpdatedAt = parsed.updatedAt || null;
        status = 'cached';
      }
    } catch {
      // İlk çalıştırmada önbellek dosyası olmayabilir
    }
  }

  async function saveManifestToDisk() {
    try {
      await ensureCacheDir();
      await fs.writeFile(
        manifestPath,
        JSON.stringify({ updatedAt: lastUpdatedAt, items }, null, 2),
        'utf8'
      );
    } catch {
      // Önbellek yazılamazsa bellek içi liste kullanılmaya devam edilir
    }
  }

  function publicItems() {
    return items.map(({ remoteUrl, ...pub }) => pub);
  }

  async function refresh() {
    await loadManifestFromDisk();
    const nowMs = nowFn();
    lastAttemptMs = nowMs;

    const nasaPromises = NASA_QUERIES.map((q) => {
      const url = `${URLS.nasaSearchBase}?q=${encodeURIComponent(q)}&media_type=image&page_size=10`;
      return fetchJson(url, fetchImpl, timeoutMs);
    });
    const wikiPromises = WIKIMEDIA_CATEGORIES.map((cat) => {
      const url =
        `${URLS.wikimediaApiBase}?action=query&generator=categorymembers` +
        `&gcmtitle=${encodeURIComponent(cat)}&gcmtype=file&gcmlimit=18` +
        `&prop=imageinfo&iiprop=url|size|mime|extmetadata&iiurlwidth=1280&format=json`;
      return fetchJson(url, fetchImpl, timeoutMs);
    });

    const [nasaResults, wikiResults] = await Promise.all([
      Promise.allSettled(nasaPromises),
      Promise.allSettled(wikiPromises),
    ]);

    const spaceItems = [];
    for (const r of nasaResults) {
      if (r.status === 'fulfilled') spaceItems.push(...parseNasaItems(r.value));
    }

    const natureItems = [];
    for (const r of wikiResults) {
      if (r.status === 'fulfilled') natureItems.push(...parseWikimediaItems(r.value));
    }

    const uniqueSpace = dedupeById(spaceItems);
    const uniqueNature = dedupeById(natureItems);
    const combined = interleaveMedia(uniqueSpace, uniqueNature, 28);

    if (combined.length > 0) {
      items = combined;
      itemsById = new Map(items.map((i) => [i.id, i]));
      lastUpdatedAt = new Date(nowMs).toISOString();
      status = 'ok';
      await saveManifestToDisk();
    } else if (items.length > 0) {
      status = 'cached';
    } else {
      status = 'offline';
    }

    return {
      status,
      offline: status === 'offline',
      updatedAt: lastUpdatedAt,
      count: items.length,
      items: publicItems(),
    };
  }

  async function getMedia({ force = false } = {}) {
    await loadManifestFromDisk();
    const age = nowFn() - lastAttemptMs;
    if (!force && items.length > 0 && lastAttemptMs > 0 && age < refreshMs) {
      return {
        status,
        offline: status === 'offline',
        updatedAt: lastUpdatedAt,
        count: items.length,
        items: publicItems(),
      };
    }

    if (!inFlight) {
      inFlight = refresh().finally(() => {
        inFlight = null;
      });
    }
    return inFlight;
  }

  async function getImage(id) {
    if (!isValidMediaId(id)) return null;
    await loadManifestFromDisk();

    const diskPath = path.join(cacheDir, `${id}.bin`);
    const metaPath = path.join(cacheDir, `${id}.type`);
    const resolvedDisk = path.resolve(diskPath);
    if (!resolvedDisk.startsWith(path.resolve(cacheDir) + path.sep)) {
      return null;
    }

    try {
      const [buffer, contentType] = await Promise.all([
        fs.readFile(resolvedDisk),
        fs.readFile(metaPath, 'utf8').catch(() => 'image/jpeg'),
      ]);
      if (buffer.length > 0) {
        return { buffer, contentType: contentType.trim() || 'image/jpeg', cached: true };
      }
    } catch {
      // Önbellekte yok, uzaktan indirilecek
    }

    const entry = itemsById.get(id);
    if (!entry?.remoteUrl) return null;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetchImpl(entry.remoteUrl, {
        signal: controller.signal,
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'image/jpeg, image/png, image/webp;q=0.9',
        },
      });
      if (!res.ok) return null;

      const contentType = (res.headers.get('content-type') || 'image/jpeg').split(';')[0].trim();
      if (!contentType.startsWith('image/')) return null;

      const arrayBuf = await res.arrayBuffer();
      const buffer = Buffer.from(arrayBuf);
      if (buffer.length === 0 || buffer.length > 8 * 1024 * 1024) return null;

      try {
        await ensureCacheDir();
        await Promise.all([
          fs.writeFile(resolvedDisk, buffer),
          fs.writeFile(metaPath, contentType, 'utf8'),
        ]);
      } catch {
        // Disk önbelleği başarısız olsa da görüntüyü sunmaya devam et
      }

      return { buffer, contentType, cached: false };
    } finally {
      clearTimeout(timer);
    }
  }

  return { getMedia, getImage };
}

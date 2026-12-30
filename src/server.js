import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import zlib from 'node:zlib';
import {
  HOST,
  HOSTS,
  PORT,
  PUBLIC_DIR,
  QUEKI_TABLET_URL,
  isAllowedHostHeader,
  isPrivateRemoteAddress,
  resolveHosts,
  resolvePort,
} from './config.js';
import { FACTS, getLocalizedFacts } from './data/facts.js';
import { createActivityService } from './services/activityService.js';
import { createBreakingService } from './services/breakingService.js';
import { createDiscoverService } from './services/discoverService.js';
import { createEventEngine } from './services/eventEngine.js';
import { createHomeLocalService } from './services/homeLocalService.js';
import { createLiveWorldService } from './services/liveWorldService.js';
import { createLocationService } from './services/locationService.js';
import { createMarketsService } from './services/marketsService.js';
import { createMediaService, isValidMediaId } from './services/mediaService.js';
import { createNewsService } from './services/newsService.js';
import { createNotificationService } from './services/notificationService.js';
import { createNottinghamService } from './services/nottinghamService.js';
import { createPreferencesService } from './services/preferencesService.js';
import { createWeatherService } from './services/weatherService.js';

const MIME_TYPES = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.js', 'application/javascript; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.svg', 'image/svg+xml'],
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.ico', 'image/x-icon'],
  ['.woff2', 'font/woff2'],
]);

function sendJson(res, statusCode, payload, cacheControl = 'no-store') {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': cacheControl,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  });
  res.end(body);
}

function sendText(res, statusCode, text) {
  res.writeHead(statusCode, {
    'Content-Type': 'text/plain; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  });
  res.end(text);
}

const gzipCache = new Map();

export async function computePublicAssetVersion(publicDir) {
  const hash = crypto.createHash('sha256');
  try {
    const entries = await fs.readdir(publicDir, { withFileTypes: true });
    const files = entries
      .filter((e) => e.isFile() && /\.(html|css|js)$/i.test(e.name))
      .map((e) => e.name)
      .sort();
    for (const name of files) {
      hash.update(name);
      hash.update('\0');
      const buf = await fs.readFile(path.join(publicDir, name));
      hash.update(buf);
      hash.update('\0');
    }
    return hash.digest('hex').slice(0, 12);
  } catch {
    return Date.now().toString(36);
  }
}

async function serveStatic(req, res, pathname, publicDir, appVersion = '') {
  const requested = pathname === '/' ? '/index.html' : pathname;
  let decoded;
  try {
    decoded = decodeURIComponent(requested);
  } catch {
    return sendText(res, 400, 'Geçersiz istek');
  }

  const normalized = path.posix.normalize(decoded);
  if (normalized.includes('..') || normalized.includes('\0')) {
    return sendText(res, 403, 'Erişim engellendi');
  }

  const targetPath = path.resolve(publicDir, `.${normalized}`);
  const rootPath = path.resolve(publicDir);
  if (targetPath !== rootPath && !targetPath.startsWith(rootPath + path.sep)) {
    return sendText(res, 403, 'Erişim engellendi');
  }

  try {
    const stat = await fs.stat(targetPath);
    if (!stat.isFile()) {
      return sendText(res, 404, 'Bulunamadı');
    }
    let content = await fs.readFile(targetPath);
    const ext = path.extname(targetPath).toLowerCase();
    const contentType = MIME_TYPES.get(ext) || 'application/octet-stream';
    const isAppAsset = ext === '.html' || ext === '.js' || ext === '.css';
    const cacheHeader = ext === '.woff2'
      ? 'public, max-age=31536000, immutable'
      : normalized.startsWith('/data/')
        ? 'public, max-age=86400'
        : isAppAsset
          ? 'no-store, no-cache, must-revalidate'
          : 'public, max-age=300';
    const headers = {
      'Content-Type': contentType,
      'Cache-Control': cacheHeader,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    };
    if (isAppAsset) {
      headers.Pragma = 'no-cache';
      headers.Expires = '0';
      if (appVersion) {
        headers.ETag = `"${appVersion}"`;
        headers['X-App-Version'] = appVersion;
      }
    }
    if (normalized === '/index.html' && appVersion) {
      let html = content.toString('utf8');
      html = html
        .replace('</head>', `    <meta name="nottingham-app-version" content="${appVersion}" />\n  </head>`)
        .replace(/href="\/styles\.css(?:\?[^"]*)?"/, `href="/styles.css?v=${appVersion}"`)
        .replace(/src="\/app\.js(?:\?[^"]*)?"/, `src="/app.js?v=${appVersion}"`);
      content = Buffer.from(html, 'utf8');
    }
    const acceptsGzip = /\bgzip\b/i.test(String(req?.headers?.['accept-encoding'] || ''));
    if (acceptsGzip && ext === '.json' && normalized.startsWith('/data/') && content.length > 1024) {
      const cacheKey = `${targetPath}:${stat.mtimeMs}`;
      let gz = gzipCache.get(cacheKey);
      if (!gz) {
        gz = zlib.gzipSync(content, { level: 6 });
        if (gzipCache.size > 16) gzipCache.clear();
        gzipCache.set(cacheKey, gz);
      }
      headers['Content-Encoding'] = 'gzip';
      headers['Vary'] = 'Accept-Encoding';
      res.writeHead(200, headers);
      res.end(gz);
      return;
    }
    res.writeHead(200, headers);
    res.end(content);
  } catch (err) {
    if (err.code === 'ENOENT') {
      return sendText(res, 404, 'Bulunamadı');
    }
    return sendText(res, 500, 'Sunucu hatası');
  }
}

async function readJsonBody(req, maxBytes = 16 * 1024) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) {
      throw new Error('İstek gövdesi çok büyük');
    }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  return JSON.parse(raw);
}

export function createAppServices(overrides = {}) {
  const weatherService = overrides.weatherService || createWeatherService();
  const breakingService = overrides.breakingService || createBreakingService();
  const mediaService = overrides.mediaService || createMediaService();
  const newsService = overrides.newsService || createNewsService({ breakingService });
  const marketsService = overrides.marketsService || createMarketsService();
  const nottinghamService = overrides.nottinghamService || createNottinghamService();
  const liveWorldService = overrides.liveWorldService || createLiveWorldService();
  const discoverService = overrides.discoverService || createDiscoverService();
  const homeLocalService = overrides.homeLocalService || createHomeLocalService();
  const locationService = overrides.locationService || createLocationService();
  const preferencesService = overrides.preferencesService || createPreferencesService({ persist: overrides.persistState !== false });
  const notificationService = overrides.notificationService || createNotificationService({ persist: overrides.persistState !== false });
  const activityService = overrides.activityService || createActivityService();
  const eventEngine = overrides.eventEngine || createEventEngine({
    notificationService,
    activityService,
    preferencesService,
    homeLocalService,
    weatherService,
    breakingService,
    persist: overrides.persistState !== false,
  });
  const facts = overrides.facts || FACTS;

  return {
    weatherService,
    breakingService,
    mediaService,
    newsService,
    marketsService,
    nottinghamService,
    liveWorldService,
    discoverService,
    homeLocalService,
    locationService,
    preferencesService,
    notificationService,
    activityService,
    eventEngine,
    facts,
  };
}

export function createRequestHandler(services, options = {}) {
  const publicDir = options.publicDir || PUBLIC_DIR;
  const startedAtMs = options.startedAtMs || Date.now();
  const logRequests = options.logRequests ?? false;
  const displayHost = options.host || HOST;
  const allowHostCheck = options.enforceHostHeader ?? true;
  let cachedAppVersion = options.appVersion || '';
  const resolveAppVersion = async () => {
    if (cachedAppVersion) return cachedAppVersion;
    cachedAppVersion = await computePublicAssetVersion(publicDir);
    return cachedAppVersion;
  };

  return async (req, res) => {
    const reqStart = Date.now();
    const method = req.method || 'GET';
    const remoteAddr = req.socket?.remoteAddress || '';

    let url;
    try {
      url = new URL(req.url || '/', `http://${displayHost}`);
    } catch {
      return sendText(res, 400, 'Geçersiz URL');
    }

    if (logRequests) {
      res.on('finish', () => {
        const ms = Date.now() - reqStart;
        console.log(
          `[${new Date().toISOString()}] ${remoteAddr || '-'} ${method} ${url.pathname} -> ${res.statusCode} (${ms}ms)`
        );
      });
    }

    if (remoteAddr && !isPrivateRemoteAddress(remoteAddr)) {
      return sendText(res, 403, 'Yalnızca özel ev ağı ve Tailscale erişimine izin verilir');
    }

    if (allowHostCheck && !isAllowedHostHeader(req.headers?.host || '')) {
      return sendText(res, 403, 'Geçersiz Host başlığı');
    }

    const isNotificationWrite = method === 'POST' && url.pathname.startsWith('/api/notifications/');
    const isRulesWrite = (method === 'PUT' || method === 'POST') && url.pathname === '/api/preferences/rules';
    if (method !== 'GET' && method !== 'HEAD' && !isNotificationWrite && !isRulesWrite) {
      return sendText(res, 405, 'Yalnızca GET desteklenir');
    }

    try {
      const force = url.searchParams.get('refresh') === '1';

      if (url.pathname === '/api/health') {
        const localAddr = req.socket?.address?.();
        const appVersion = await resolveAppVersion();
        return sendJson(res, 200, {
          ok: true,
          host: localAddr?.address || displayHost,
          port: localAddr?.port ?? null,
          uptimeSec: Math.floor((Date.now() - startedAtMs) / 1000),
          time: new Date().toISOString(),
          quekiTabletUrl: QUEKI_TABLET_URL,
          version: '4.2.0',
          appVersion,
        });
      }

      if (url.pathname === '/api/version' && method === 'GET') {
        const appVersion = await resolveAppVersion();
        return sendJson(res, 200, {
          ok: true,
          version: appVersion,
          build: '4.2.0',
          startedAt: new Date(startedAtMs).toISOString(),
        }, 'no-store, no-cache, must-revalidate');
      }

      /* ── V4 Real-Time SSE, Notifications, Activities & Rules ── */
      if (url.pathname === '/api/events/stream' && method === 'GET') {
        const deviceId = url.searchParams.get('deviceId') || 'default';
        const appVersion = await resolveAppVersion();
        services.notificationService.addSseClient(req, res, deviceId, {
          initialActivities: services.activityService.getActivities(),
          appVersion,
        });
        return;
      }

      if (url.pathname === '/api/notifications' && method === 'GET') {
        const deviceId = url.searchParams.get('deviceId') || 'default';
        const unreadOnly = url.searchParams.get('unreadOnly') === '1';
        return sendJson(res, 200, services.notificationService.list(deviceId, { unreadOnly }));
      }

      if (isNotificationWrite) {
        let body = {};
        try {
          body = await readJsonBody(req);
        } catch {
          return sendJson(res, 400, { ok: false, error: 'Invalid JSON body' });
        }
        const deviceId = body.deviceId || url.searchParams.get('deviceId') || 'default';
        if (url.pathname === '/api/notifications/read-all') {
          return sendJson(res, 200, await services.notificationService.markAllRead(deviceId));
        }
        if (url.pathname === '/api/notifications/clear') {
          return sendJson(res, 200, await services.notificationService.clearVisible(deviceId, body.ids));
        }
        const readMatch = url.pathname.match(/^\/api\/notifications\/([A-Za-z0-9_-]+)\/read$/);
        if (readMatch) {
          return sendJson(res, 200, await services.notificationService.markRead(readMatch[1], deviceId));
        }
        const dismissMatch = url.pathname.match(/^\/api\/notifications\/([A-Za-z0-9_-]+)\/dismiss$/);
        if (dismissMatch) {
          return sendJson(res, 200, await services.notificationService.dismiss(dismissMatch[1], deviceId));
        }
        return sendJson(res, 404, { ok: false, error: 'Not found' });
      }

      if (url.pathname === '/api/activities' && method === 'GET') {
        return sendJson(res, 200, services.activityService.getActivities());
      }

      if (url.pathname === '/api/preferences/rules') {
        if (method === 'GET') {
          return sendJson(res, 200, services.preferencesService.getRules());
        }
        let body = {};
        try {
          body = await readJsonBody(req);
        } catch {
          return sendJson(res, 400, { ok: false, error: 'Invalid JSON body' });
        }
        if (body.reset === true) {
          return sendJson(res, 200, await services.preferencesService.resetRules(body.section || null));
        }
        return sendJson(res, 200, await services.preferencesService.updateRules(body));
      }

      if (url.pathname === '/api/locations/search') {
        const q = url.searchParams.get('q') || '';
        const lang = url.searchParams.get('lang') === 'tr' ? 'tr' : 'en';
        return sendJson(res, 200, await services.locationService.searchLocations(q, lang));
      }

      if (url.pathname === '/api/weather') {
        const lat = url.searchParams.get('lat');
        const lon = url.searchParams.get('lon');
        const name = url.searchParams.get('name');
        const timezone = url.searchParams.get('tz');
        return sendJson(res, 200, await services.weatherService.getWeather({
          force,
          lat: lat !== null ? Number(lat) : undefined,
          lon: lon !== null ? Number(lon) : undefined,
          name: name || undefined,
          timezone: timezone || undefined,
        }));
      }

      if (url.pathname === '/api/breaking') {
        return sendJson(res, 200, await services.breakingService.getBreaking({ force }));
      }

      if (url.pathname === '/api/news/world') {
        const lang = url.searchParams.get('lang') === 'en' ? 'en' : 'tr';
        return sendJson(res, 200, await services.newsService.getWorldNews({ force, lang }));
      }

      if (url.pathname === '/api/news/tech') {
        const lang = url.searchParams.get('lang') === 'en' ? 'en' : 'tr';
        return sendJson(res, 200, await services.newsService.getTechNews({ force, lang }));
      }

      if (url.pathname === '/api/markets') {
        const rawSymbols = url.searchParams.get('symbols') || '';
        const symbols = rawSymbols ? rawSymbols.split(',').map((s) => s.trim()).filter(Boolean) : null;
        const range = url.searchParams.get('range') || '1d';
        return sendJson(res, 200, await services.marketsService.getMarkets({ force, symbols, range }));
      }

      if (url.pathname === '/api/nottingham') {
        return sendJson(res, 200, await services.nottinghamService.getNottingham({ force }));
      }

      if (url.pathname === '/api/live-world') {
        return sendJson(res, 200, await services.liveWorldService.getLiveWorld({ force }));
      }

      if (url.pathname === '/api/discover') {
        const lang = url.searchParams.get('lang') === 'en' ? 'en' : 'tr';
        return sendJson(res, 200, await services.discoverService.getDiscover({ force, lang }));
      }

      if (url.pathname === '/api/home') {
        return sendJson(res, 200, await services.homeLocalService.getHomeDevices());
      }

      if (url.pathname === '/api/family') {
        const cleanIp = remoteAddr.replace(/^::ffff:/i, '');
        const isLoopback = cleanIp === '127.0.0.1' || cleanIp === '::1';
        const reqMeta = {
          remoteAddr: cleanIp,
          isLoopback,
          familyKeyHeader: String(req.headers?.['x-nottingham-family-key'] || ''),
          isTailscaleHttps:
            String(req.headers?.['x-forwarded-proto'] || '').toLowerCase() === 'https' &&
            String(req.headers?.['tailscale-user-login'] || '').length > 0,
        };
        return sendJson(res, 200, await services.homeLocalService.getFamilyStatus(reqMeta));
      }

      if (url.pathname === '/api/system') {
        return sendJson(res, 200, await services.homeLocalService.getSystemStatus({ force }));
      }

      if (url.pathname === '/api/media') {
        return sendJson(res, 200, await services.mediaService.getMedia({ force }));
      }

      if (url.pathname.startsWith('/api/media/image/')) {
        const id = url.pathname.slice('/api/media/image/'.length);
        if (!isValidMediaId(id)) {
          return sendText(res, 400, 'Geçersiz görsel kimliği');
        }
        const image = await services.mediaService.getImage(id);
        if (!image) {
          return sendText(res, 404, 'Görsel bulunamadı');
        }
        res.writeHead(200, {
          'Content-Type': image.contentType,
          'Content-Length': image.buffer.length,
          'Cache-Control': 'public, max-age=86400',
          'X-Content-Type-Options': 'nosniff',
        });
        res.end(image.buffer);
        return;
      }

      if (url.pathname === '/api/facts') {
        const lang = url.searchParams.get('lang') === 'tr' ? 'tr' : 'en';
        const items = lang === 'en' ? getLocalizedFacts('en') : services.facts;
        return sendJson(
          res,
          200,
          { count: items.length, lang, items },
          'public, max-age=3600'
        );
      }

      if (url.pathname === '/favicon.ico') {
        res.writeHead(204, { 'Cache-Control': 'public, max-age=86400' });
        res.end();
        return;
      }

      await serveStatic(req, res, url.pathname, publicDir, await resolveAppVersion());
    } catch (err) {
      console.error(`[NottinghamLive] Hata (${url.pathname}):`, err?.message || err);
      if (!res.headersSent) {
        sendJson(res, 500, { ok: false, error: 'Sunucu hatası' });
      }
    }
  };
}

export function createAppServer(options = {}) {
  const hosts = resolveHosts(options.host ?? HOST);
  const services = createAppServices(options);
  const handler = createRequestHandler(services, {
    publicDir: options.publicDir,
    logRequests: options.logRequests ?? false,
    host: hosts[0],
    enforceHostHeader: options.enforceHostHeader ?? true,
  });
  return http.createServer(handler);
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const hosts = resolveHosts(process.env.HOST ?? HOSTS.join(','));
  const port = resolvePort(process.env.PORT ?? PORT);
  const services = createAppServices();
  const startedAtMs = Date.now();
  const servers = [];

  for (const host of hosts) {
    const server = http.createServer(
      createRequestHandler(services, {
        logRequests: true,
        host,
        startedAtMs,
      })
    );
    server.on('error', (err) => {
      console.error(`[NottinghamLive] Dinleme hatası (${host}:${port}):`, err?.message || err);
    });
    server.listen(port, host, () => {
      console.log(`[NottinghamLive] Çalışıyor: http://${host}:${port}`);
    });
    servers.push(server);
  }

  console.log('[NottinghamLive] Güvenlik: Yalnızca loopback, özel ev ağı ve Tailscale bağlantıları kabul edilir.');
  services.eventEngine?.start?.();

  const shutdown = () => {
    void services.eventEngine?.stop?.();
    services.notificationService?.close?.();
    services.homeLocalService?.close?.();
    let remaining = servers.length;
    if (remaining === 0) process.exit(0);
    for (const s of servers) {
      s.close(() => {
        remaining--;
        if (remaining <= 0) process.exit(0);
      });
    }
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

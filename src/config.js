import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const PROJECT_ROOT = path.resolve(__dirname, '..');
export const PUBLIC_DIR = path.join(PROJECT_ROOT, 'public');
export const MEDIA_CACHE_DIR = path.join(PROJECT_ROOT, '.cache', 'media');

export const NOTTINGHAM = Object.freeze({
  name: 'Nottingham',
  latitude: 52.9548,
  longitude: -1.1581,
  timezone: 'Europe/London',
});

export const URLS = Object.freeze({
  openMeteoForecast:
    'https://api.open-meteo.com/v1/forecast?latitude=52.9548&longitude=-1.1581&current=temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,rain,showers,snowfall,weather_code,wind_speed_10m,is_day&hourly=temperature_2m,precipitation_probability,precipitation,weather_code,wind_speed_10m&forecast_days=2&timezone=Europe%2FLondon',
  openMeteoAirQuality:
    'https://air-quality-api.open-meteo.com/v1/air-quality?latitude=52.9548&longitude=-1.1581&current=european_aqi,pm2_5&timezone=Europe%2FLondon',
  bbcUkRss: 'https://feeds.bbci.co.uk/news/uk/rss.xml',
  bbcWorldRss: 'https://feeds.bbci.co.uk/news/world/rss.xml',
  nasaSearchBase: 'https://images-api.nasa.gov/search',
  wikimediaApiBase: 'https://commons.wikimedia.org/w/api.php',
  yahooChartBase: 'https://query1.finance.yahoo.com/v8/finance/chart',
  openSkyUk:
    'https://opensky-network.org/api/states/all?lamin=51.5&lomin=-3.0&lamax=54.5&lomax=1.0',
  usgsQuakesDay:
    'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_day.geojson',
  whereTheIss: 'https://api.wheretheiss.at/v1/satellites/25544',
  openNotifyIss: 'http://api.open-notify.org/iss-now.json',
  wikiTrOnThisDayBase: 'https://tr.wikipedia.org/api/rest_v1/feed/onthisday/events',
  nctServiceUpdates: 'https://www.nctx.co.uk/service-updates',
  visitNottinghamEvents: 'https://www.visit-nottinghamshire.co.uk/whats-on',
  internetProbeUrl: 'https://api.open-meteo.com/v1/forecast?latitude=52.95&longitude=-1.15&current=temperature_2m',
});

export const HOME_HUB_URL = (process.env.HOME_HUB_URL || '').replace(/\/+$/, '');
export const CAT_ALERT_DIR = process.env.CAT_ALERT_DIR || '';

export const MARKET_SYMBOLS = Object.freeze([
  Object.freeze({ id: 'gbptry', symbol: 'GBPTRY=X', label: 'GBP/TRY', unit: '₺', decimals: 2, kind: 'fx' }),
  Object.freeze({ id: 'usdtry', symbol: 'USDTRY=X', label: 'USD/TRY', unit: '₺', decimals: 2, kind: 'fx' }),
  Object.freeze({ id: 'gold', symbol: 'GC=F', label: 'Altın (Ons)', unit: '$', decimals: 1, kind: 'commodity' }),
  Object.freeze({ id: 'btc', symbol: 'BTC-USD', label: 'Bitcoin (BTC)', unit: '$', decimals: 0, kind: 'crypto' }),
  Object.freeze({ id: 'nasdaq', symbol: '^IXIC', label: 'NASDAQ', unit: '', decimals: 0, kind: 'index' }),
  Object.freeze({ id: 'ftse', symbol: '^FTSE', label: 'FTSE 100', unit: '', decimals: 0, kind: 'index' }),
]);

export const MARKET_CATALOG = Object.freeze([
  ...MARKET_SYMBOLS,
  Object.freeze({ id: 'eurtry', symbol: 'EURTRY=X', label: 'EUR/TRY', unit: '₺', decimals: 2, kind: 'fx' }),
  Object.freeze({ id: 'gbpusd', symbol: 'GBPUSD=X', label: 'GBP/USD', unit: '$', decimals: 4, kind: 'fx' }),
  Object.freeze({ id: 'silver', symbol: 'SI=F', label: 'Silver (oz)', unit: '$', decimals: 2, kind: 'commodity' }),
  Object.freeze({ id: 'oil', symbol: 'CL=F', label: 'Crude Oil', unit: '$', decimals: 2, kind: 'commodity' }),
  Object.freeze({ id: 'eth', symbol: 'ETH-USD', label: 'Ethereum (ETH)', unit: '$', decimals: 0, kind: 'crypto' }),
  Object.freeze({ id: 'sp500', symbol: '^GSPC', label: 'S&P 500', unit: '', decimals: 0, kind: 'index' }),
  Object.freeze({ id: 'aapl', symbol: 'AAPL', label: 'Apple', unit: '$', decimals: 2, kind: 'stock' }),
  Object.freeze({ id: 'msft', symbol: 'MSFT', label: 'Microsoft', unit: '$', decimals: 2, kind: 'stock' }),
  Object.freeze({ id: 'nvda', symbol: 'NVDA', label: 'NVIDIA', unit: '$', decimals: 2, kind: 'stock' }),
  Object.freeze({ id: 'tsla', symbol: 'TSLA', label: 'Tesla', unit: '$', decimals: 2, kind: 'stock' }),
]);

export const NOTTINGHAM_FEEDS = Object.freeze([
  Object.freeze({
    id: 'bbc-nottingham',
    name: 'BBC Nottingham',
    url: 'https://feeds.bbci.co.uk/news/england/nottingham/rss.xml',
    lang: 'en',
  }),
  Object.freeze({
    id: 'my-nottingham',
    name: 'My Nottingham News',
    url: 'https://www.mynottinghamnews.co.uk/feed/',
    lang: 'en',
  }),
]);

export const NEWS_FEEDS = Object.freeze({
  world: Object.freeze([
    Object.freeze({
      id: 'bbc-tr',
      name: 'BBC Türkçe',
      url: 'https://feeds.bbci.co.uk/turkce/rss.xml',
      lang: 'tr',
    }),
    Object.freeze({
      id: 'dw-tr',
      name: 'DW Türkçe',
      url: 'https://rss.dw.com/xml/rss-tur-all',
      lang: 'tr',
    }),
    Object.freeze({
      id: 'euronews-tr',
      name: 'Euronews Türkçe',
      url: 'https://tr.euronews.com/rss',
      lang: 'tr',
    }),
    Object.freeze({
      id: 'bbc-world',
      name: 'BBC World',
      url: 'https://feeds.bbci.co.uk/news/world/rss.xml',
      lang: 'en',
    }),
    Object.freeze({
      id: 'guardian-world',
      name: 'The Guardian',
      url: 'https://www.theguardian.com/world/rss',
      lang: 'en',
    }),
  ]),
  tech: Object.freeze([
    Object.freeze({
      id: 'webrazzi-ai',
      name: 'Webrazzi AI',
      url: 'https://webrazzi.com/kategori/yapay-zeka/feed/',
      lang: 'tr',
      defaultAi: true,
    }),
    Object.freeze({
      id: 'webrazzi',
      name: 'Webrazzi',
      url: 'https://webrazzi.com/feed/',
      lang: 'tr',
    }),
    Object.freeze({
      id: 'technopat',
      name: 'Technopat',
      url: 'https://www.technopat.net/feed/',
      lang: 'tr',
    }),
    Object.freeze({
      id: 'webtekno',
      name: 'Webtekno',
      url: 'https://www.webtekno.com/rss.xml',
      lang: 'tr',
    }),
    Object.freeze({
      id: 'bbc-tech',
      name: 'BBC Technology',
      url: 'https://feeds.bbci.co.uk/news/technology/rss.xml',
      lang: 'en',
    }),
    Object.freeze({
      id: 'techcrunch-ai',
      name: 'TechCrunch AI',
      url: 'https://techcrunch.com/category/artificial-intelligence/feed/',
      lang: 'en',
      defaultAi: true,
    }),
    Object.freeze({
      id: 'verge-ai',
      name: 'The Verge AI',
      url: 'https://www.theverge.com/rss/ai-artificial-intelligence/index.xml',
      lang: 'en',
      defaultAi: true,
    }),
    Object.freeze({
      id: 'mit-tech',
      name: 'MIT Tech Review',
      url: 'https://www.technologyreview.com/feed/',
      lang: 'en',
    }),
    Object.freeze({
      id: 'openai-news',
      name: 'OpenAI',
      url: 'https://openai.com/news/rss.xml',
      lang: 'en',
      defaultAi: true,
    }),
  ]),
});

export const USER_AGENT = 'NottinghamLive/2.0 (private-home-display)';

export const TIMINGS = Object.freeze({
  fetchTimeoutMs: 10_000,
  weatherRefreshMs: 5 * 60 * 1000,
  breakingRefreshMs: 90 * 1000,
  breakingMaxAgeMs: 90 * 60 * 1000,
  breakingFutureSkewMs: 5 * 60 * 1000,
  breakingDisplayDurationMs: 60 * 1000,
  mediaRefreshMs: 6 * 60 * 60 * 1000,
  newsRefreshMs: 4 * 60 * 1000,
  marketsRefreshMs: 2 * 60 * 1000,
  nottinghamRefreshMs: 5 * 60 * 1000,
  liveWorldRefreshMs: 60 * 1000,
  issRefreshMs: 20 * 1000,
  discoverRefreshMs: 6 * 60 * 60 * 1000,
  systemRefreshMs: 30 * 1000,
});

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1']);

function normalizeIp(rawIp) {
  if (typeof rawIp !== 'string') return '';
  let ip = rawIp.trim().toLowerCase();
  if (ip.startsWith('::ffff:')) ip = ip.slice(7);
  const zoneIdx = ip.indexOf('%');
  if (zoneIdx !== -1) ip = ip.slice(0, zoneIdx);
  return ip;
}

export function isPrivateIpv4(ip) {
  const parts = ip.split('.');
  if (parts.length !== 4) return false;
  const nums = parts.map((p) => (/^\d+$/.test(p) ? Number(p) : -1));
  if (nums.some((n) => n < 0 || n > 255)) return false;
  const [a, b] = nums;
  if (a === 127) return true; // Loopback
  if (a === 10) return true; // RFC1918
  if (a === 172 && b >= 16 && b <= 31) return true; // RFC1918
  if (a === 192 && b === 168) return true; // RFC1918
  if (a === 100 && b >= 64 && b <= 127) return true; // Tailscale CGNAT
  return false;
}

export function isPrivateRemoteAddress(addr) {
  const ip = normalizeIp(addr);
  if (!ip) return false;
  if (ip === '::1') return true;
  if (ip.startsWith('fc') || ip.startsWith('fd')) return true; // IPv6 ULA / Tailscale fd7a::
  if (ip.startsWith('fe80:')) return true; // Link-local IPv6
  return isPrivateIpv4(ip);
}

export function isAllowedHostHeader(hostHeader) {
  if (typeof hostHeader !== 'string' || !hostHeader.trim()) return true;
  let host = hostHeader.trim().toLowerCase();
  if (host.startsWith('[')) {
    const end = host.indexOf(']');
    if (end !== -1) host = host.slice(1, end);
  } else {
    host = host.split(':')[0];
  }
  if (LOOPBACK_HOSTS.has(host)) return true;
  if (isPrivateIpv4(host)) return true;
  return false;
}

export function resolveHost(envHost) {
  const candidate = (envHost || '127.0.0.1').trim();
  if (!LOOPBACK_HOSTS.has(candidate)) {
    throw new Error(
      `Güvenlik kısıtlaması: Yalnızca yerel loopback adreslerine izin verilir (127.0.0.1, localhost, ::1). İstenen: "${candidate}"`
    );
  }
  return candidate;
}

export function resolveHosts(envHost) {
  const raw = (envHost || '127.0.0.1').trim();
  const list = raw
    .split(',')
    .map((h) => h.trim())
    .filter(Boolean);
  if (list.length === 0) return ['127.0.0.1'];

  for (const h of list) {
    if (h === '0.0.0.0' || h === '::' || h === '*') {
      throw new Error(
        `Güvenlik kısıtlaması: Genel ağa açık bağlamaya izin verilmez ("${h}"). Yalnızca loopback veya özel ağ IP'leri kullanılabilir.`
      );
    }
    if (!LOOPBACK_HOSTS.has(h) && !isPrivateIpv4(normalizeIp(h))) {
      throw new Error(
        `Güvenlik kısıtlaması: Yalnızca loopback, özel ev ağı veya Tailscale IP adreslerine izin verilir. İstenen: "${h}"`
      );
    }
  }
  return [...new Set(list)];
}

export function resolvePort(envPort) {
  if (envPort === undefined || envPort === '') return 8787;
  const parsed = Number(envPort);
  if (!Number.isInteger(parsed) || parsed < 0 || parsed > 65535) {
    throw new Error(`Geçersiz PORT değeri: "${envPort}"`);
  }
  return parsed;
}

export function resolveHttpsUrl(rawUrl, fallbackUrl) {
  const candidate = typeof rawUrl === 'string' && rawUrl.trim() ? rawUrl.trim() : fallbackUrl;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    // Fall through to fallback
  }
  return fallbackUrl;
}

export const QUEKI_TABLET_URL = resolveHttpsUrl(
  process.env.QUEKI_TABLET_URL,
  'https://queki.app/tablet'
);

export const HOST = resolveHosts(process.env.HOST)[0];
export const HOSTS = resolveHosts(process.env.HOST);
export const PORT = resolvePort(process.env.PORT);

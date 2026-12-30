import crypto from 'node:crypto';
import path from 'node:path';
import { readJsonSyncSafe, resolveStateDir, writeJsonAtomic } from './preferencesService.js';

export const NOTIFICATION_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
export const MAX_NOTIFICATIONS = 500;
const VALID_SEVERITIES = new Set(['success', 'info', 'warning', 'critical']);

export function sanitizeDeviceId(raw) {
  if (typeof raw !== 'string') return 'default';
  const cleaned = raw.trim().replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
  return cleaned || 'default';
}

function makeNotificationId(nowMs) {
  return `n_${nowMs.toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
}

export function createNotificationService(options = {}) {
  const nowFn = options.nowFn || (() => Date.now());
  const stateDir = options.stateDir || resolveStateDir();
  const filePath = options.filePath || path.join(stateDir, 'notifications.json');
  const persist = options.persist !== false;
  const maxItems = options.maxItems ?? MAX_NOTIFICATIONS;
  const retentionMs = options.retentionMs ?? NOTIFICATION_RETENTION_MS;

  const initial = persist ? readJsonSyncSafe(filePath, { items: [], seq: 0, dedupe: {} }) : null;
  let items = Array.isArray(initial?.items) ? initial.items : [];
  let seq = typeof initial?.seq === 'number' && Number.isFinite(initial.seq) ? initial.seq : 0;
  let dedupeMap = initial?.dedupe && typeof initial.dedupe === 'object' ? initial.dedupe : {};
  let saveTimer = null;
  let savePromise = Promise.resolve();

  const sseClients = new Set();
  let keepaliveTimer = null;

  function prune(nowMs = nowFn()) {
    const cutoff = nowMs - retentionMs;
    items = items.filter((it) => {
      if (!it || typeof it !== 'object') return false;
      const createdMs = Date.parse(it.createdAt || '');
      if (!Number.isFinite(createdMs) || createdMs < cutoff) return false;
      if (it.expiresAt) {
        const expMs = Date.parse(it.expiresAt);
        if (Number.isFinite(expMs) && expMs <= nowMs) return false;
      }
      return true;
    });
    if (items.length > maxItems) {
      items = items.slice(0, maxItems);
    }
    const nextDedupe = {};
    for (const [k, expMs] of Object.entries(dedupeMap)) {
      if (typeof expMs === 'number' && expMs > nowMs) nextDedupe[k] = expMs;
    }
    dedupeMap = nextDedupe;
  }

  function scheduleSave(immediate = false) {
    if (!persist) return Promise.resolve();
    const doWrite = () => {
      const snapshot = { version: 4, seq, items, dedupe: dedupeMap };
      savePromise = savePromise.then(() => writeJsonAtomic(filePath, snapshot)).catch(() => {});
      return savePromise;
    };
    if (immediate) {
      clearTimeout(saveTimer);
      saveTimer = null;
      return doWrite();
    }
    if (!saveTimer) {
      saveTimer = setTimeout(() => {
        saveTimer = null;
        void doWrite();
      }, 150);
      if (saveTimer.unref) saveTimer.unref();
    }
    return savePromise;
  }

  function formatForDevice(item, deviceId) {
    const read = Boolean(item.readBy && item.readBy[deviceId]);
    const dismissed = Boolean(item.dismissedBy && item.dismissedBy[deviceId]);
    return {
      id: item.id,
      seq: item.seq,
      createdAt: item.createdAt,
      expiresAt: item.expiresAt || null,
      source: item.source,
      category: item.category,
      severity: item.severity,
      titleEn: item.titleEn,
      titleTr: item.titleTr,
      bodyEn: item.bodyEn || '',
      bodyTr: item.bodyTr || '',
      action: item.action || null,
      meta: item.meta || null,
      read,
      dismissed,
    };
  }

  function broadcastSse(eventName, payloadFn, eventSeq = null) {
    if (sseClients.size === 0) return;
    for (const client of sseClients) {
      try {
        const data = typeof payloadFn === 'function' ? payloadFn(client.deviceId) : payloadFn;
        if (data === null || data === undefined) continue;
        let chunk = '';
        if (eventSeq !== null) chunk += `id: ${eventSeq}\n`;
        chunk += `event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`;
        client.res.write(chunk);
      } catch {
        sseClients.delete(client);
      }
    }
  }

  function getUnreadCount(rawDeviceId) {
    const deviceId = sanitizeDeviceId(rawDeviceId);
    prune();
    let count = 0;
    for (const it of items) {
      if (it.dismissedBy && it.dismissedBy[deviceId]) continue;
      if (!(it.readBy && it.readBy[deviceId])) count += 1;
    }
    return count;
  }

  function list(rawDeviceId, { unreadOnly = false, includeDismissed = false, limit = 150 } = {}) {
    const deviceId = sanitizeDeviceId(rawDeviceId);
    prune();
    const out = [];
    for (const it of items) {
      const formatted = formatForDevice(it, deviceId);
      if (!includeDismissed && formatted.dismissed) continue;
      if (unreadOnly && formatted.read) continue;
      out.push(formatted);
      if (out.length >= limit) break;
    }
    return {
      deviceId,
      unreadCount: getUnreadCount(deviceId),
      latestSeq: seq,
      items: out,
    };
  }

  async function add(input, { cooldownMs = 0, immediateSave = false } = {}) {
    if (!input || typeof input !== 'object') return null;
    const nowMs = nowFn();
    prune(nowMs);

    const dedupeKey = typeof input.dedupeKey === 'string' && input.dedupeKey.trim()
      ? input.dedupeKey.trim().slice(0, 160)
      : null;

    if (dedupeKey && dedupeMap[dedupeKey] && dedupeMap[dedupeKey] > nowMs) {
      return null;
    }

    const severity = VALID_SEVERITIES.has(input.severity) ? input.severity : 'info';
    const createdAt = typeof input.createdAt === 'string' && Number.isFinite(Date.parse(input.createdAt))
      ? new Date(Date.parse(input.createdAt)).toISOString()
      : new Date(nowMs).toISOString();
    const expiresAt = typeof input.expiresAt === 'string' && Number.isFinite(Date.parse(input.expiresAt))
      ? new Date(Date.parse(input.expiresAt)).toISOString()
      : new Date(nowMs + retentionMs).toISOString();

    seq += 1;
    const record = {
      id: makeNotificationId(nowMs),
      seq,
      dedupeKey,
      createdAt,
      expiresAt,
      source: String(input.source || 'system').slice(0, 40),
      category: String(input.category || 'system').slice(0, 40),
      severity,
      titleEn: String(input.titleEn || input.title || 'Notification').slice(0, 140),
      titleTr: String(input.titleTr || input.titleEn || input.title || 'Bildirim').slice(0, 140),
      bodyEn: String(input.bodyEn || input.body || '').slice(0, 320),
      bodyTr: String(input.bodyTr || input.bodyEn || input.body || '').slice(0, 320),
      action: input.action && typeof input.action === 'object' ? input.action : null,
      meta: input.meta && typeof input.meta === 'object' ? input.meta : null,
      readBy: {},
      dismissedBy: {},
    };

    items.unshift(record);
    if (items.length > maxItems) items = items.slice(0, maxItems);
    if (dedupeKey) {
      const ttl = cooldownMs > 0 ? cooldownMs : 24 * 60 * 60 * 1000;
      dedupeMap[dedupeKey] = nowMs + ttl;
    }

    await scheduleSave(immediateSave);
    broadcastSse('notification', (deviceId) => ({
      item: formatForDevice(record, deviceId),
      unreadCount: getUnreadCount(deviceId),
    }), record.seq);

    return record;
  }

  async function markRead(id, rawDeviceId) {
    const deviceId = sanitizeDeviceId(rawDeviceId);
    const target = items.find((it) => it.id === id);
    if (!target) return { ok: false, unreadCount: getUnreadCount(deviceId) };
    if (!target.readBy) target.readBy = {};
    target.readBy[deviceId] = true;
    await scheduleSave(false);
    const unreadCount = getUnreadCount(deviceId);
    broadcastSse('unread', (dev) => (dev === deviceId ? { unreadCount } : null));
    return { ok: true, unreadCount };
  }

  async function dismiss(id, rawDeviceId) {
    const deviceId = sanitizeDeviceId(rawDeviceId);
    const target = items.find((it) => it.id === id);
    if (!target) return { ok: false, unreadCount: getUnreadCount(deviceId) };
    if (!target.dismissedBy) target.dismissedBy = {};
    if (!target.readBy) target.readBy = {};
    target.dismissedBy[deviceId] = true;
    target.readBy[deviceId] = true;
    await scheduleSave(false);
    const unreadCount = getUnreadCount(deviceId);
    broadcastSse('unread', (dev) => (dev === deviceId ? { unreadCount } : null));
    return { ok: true, unreadCount };
  }

  async function markAllRead(rawDeviceId) {
    const deviceId = sanitizeDeviceId(rawDeviceId);
    for (const it of items) {
      if (!it.readBy) it.readBy = {};
      it.readBy[deviceId] = true;
    }
    await scheduleSave(false);
    broadcastSse('unread', (dev) => (dev === deviceId ? { unreadCount: 0 } : null));
    return { ok: true, unreadCount: 0 };
  }

  async function clearVisible(rawDeviceId, ids = null) {
    const deviceId = sanitizeDeviceId(rawDeviceId);
    const filterSet = Array.isArray(ids) && ids.length > 0 ? new Set(ids) : null;
    for (const it of items) {
      if (filterSet && !filterSet.has(it.id)) continue;
      if (!it.dismissedBy) it.dismissedBy = {};
      if (!it.readBy) it.readBy = {};
      it.dismissedBy[deviceId] = true;
      it.readBy[deviceId] = true;
    }
    await scheduleSave(false);
    const unreadCount = getUnreadCount(deviceId);
    broadcastSse('unread', (dev) => (dev === deviceId ? { unreadCount } : null));
    return { ok: true, unreadCount };
  }

  function publishActivity(activities) {
    broadcastSse('activity', activities);
  }

  function ensureKeepalive() {
    if (keepaliveTimer) return;
    keepaliveTimer = setInterval(() => {
      for (const client of sseClients) {
        try {
          client.res.write(': keepalive\n\n');
        } catch {
          sseClients.delete(client);
        }
      }
      if (sseClients.size === 0) {
        clearInterval(keepaliveTimer);
        keepaliveTimer = null;
      }
    }, 25_000);
    if (keepaliveTimer.unref) keepaliveTimer.unref();
  }

  function addSseClient(req, res, rawDeviceId, { initialActivities = null, appVersion = null } = {}) {
    const deviceId = sanitizeDeviceId(rawDeviceId);
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    });

    const client = { res, deviceId };
    sseClients.add(client);
    ensureKeepalive();

    const unreadCount = getUnreadCount(deviceId);
    res.write(`event: hello\ndata: ${JSON.stringify({ deviceId, unreadCount, latestSeq: seq, appVersion })}\n\n`);
    if (initialActivities) {
      res.write(`event: activity\ndata: ${JSON.stringify(initialActivities)}\n\n`);
    }

    // Catch up missed events on reconnect via Last-Event-ID
    const lastIdHeader = Number(req?.headers?.['last-event-id'] || '');
    if (Number.isFinite(lastIdHeader) && lastIdHeader > 0 && lastIdHeader < seq) {
      const missed = items
        .filter((it) => typeof it.seq === 'number' && it.seq > lastIdHeader)
        .sort((a, b) => a.seq - b.seq);
      for (const m of missed) {
        const formatted = formatForDevice(m, deviceId);
        if (formatted.dismissed) continue;
        res.write(`id: ${m.seq}\nevent: notification\ndata: ${JSON.stringify({ item: formatted, unreadCount, catchup: true })}\n\n`);
      }
    }

    const cleanup = () => {
      sseClients.delete(client);
      if (sseClients.size === 0 && keepaliveTimer) {
        clearInterval(keepaliveTimer);
        keepaliveTimer = null;
      }
    };
    req?.on?.('close', cleanup);
    res.on?.('close', cleanup);
    return cleanup;
  }

  async function flush() {
    if (saveTimer) {
      await scheduleSave(true);
    } else {
      await savePromise;
    }
  }

  function close() {
    clearTimeout(saveTimer);
    saveTimer = null;
    clearInterval(keepaliveTimer);
    keepaliveTimer = null;
    for (const client of sseClients) {
      try { client.res.end(); } catch {}
    }
    sseClients.clear();
  }

  prune();

  return {
    list,
    add,
    markRead,
    dismiss,
    markAllRead,
    clearVisible,
    getUnreadCount,
    publishActivity,
    addSseClient,
    flush,
    close,
    filePath,
  };
}

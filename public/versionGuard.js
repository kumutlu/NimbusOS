export const RELOAD_COOLDOWN_MS = 60_000;
export const INTERACTION_GRACE_MS = 8_000;

/**
 * Decides whether a permanently-running dashboard tab should auto-reload
 * to pick up a newly deployed asset version. Prevents reload loops and
 * never interrupts typing or recent user interaction.
 */
export function shouldAutoReload({
  clientVersion,
  serverVersion,
  lastReloadVersion = '',
  lastReloadAtMs = 0,
  nowMs = Date.now(),
  isEditingInput = false,
  lastInteractionMs = 0,
} = {}) {
  if (!clientVersion || !serverVersion) return false;
  const c = String(clientVersion).trim();
  const s = String(serverVersion).trim();
  if (!c || !s || c === s) return false;
  if (isEditingInput) return false;
  if (lastInteractionMs > 0 && nowMs - lastInteractionMs < INTERACTION_GRACE_MS) return false;
  if (lastReloadVersion === s && nowMs - Number(lastReloadAtMs || 0) < RELOAD_COOLDOWN_MS) return false;
  return true;
}

export function buildCacheBustUrl(currentHref, version) {
  try {
    const url = new URL(currentHref);
    if (version) url.searchParams.set('_v', String(version).trim());
    return url.toString();
  } catch {
    return currentHref;
  }
}

export function cleanCacheBustUrl(currentHref) {
  try {
    const url = new URL(currentHref);
    if (!url.searchParams.has('_v')) return null;
    url.searchParams.delete('_v');
    return url.pathname + url.search + url.hash;
  } catch {
    return null;
  }
}

export const COMPLETION_HOLD_MS = 15_000;

export function createActivityService(options = {}) {
  const nowFn = options.nowFn || (() => Date.now());
  let bambuActivity = null;
  let completionUntilMs = 0;

  function buildBambuActivity(bambuStatus, { completedEvent = false } = {}) {
    const nowMs = nowFn();
    if (!bambuStatus || !bambuStatus.telemetry) {
      if (bambuActivity && completionUntilMs > nowMs) {
        return bambuActivity;
      }
      bambuActivity = null;
      return null;
    }

    const tel = bambuStatus.telemetry;
    const cState = String(tel.canonicalState || tel.state || 'UNKNOWN').toUpperCase();

    if (completedEvent) {
      completionUntilMs = nowMs + COMPLETION_HOLD_MS;
      bambuActivity = {
        active: true,
        phase: 'completed',
        printerName: bambuStatus.name || 'Bambu Lab A1',
        jobId: tel.jobId || null,
        jobName: tel.jobName || null,
        progressPercent: 100,
        remainingMinutes: 0,
        etaIso: new Date(nowMs).toISOString(),
        layer: tel.totalLayers ?? tel.layer ?? null,
        totalLayers: tel.totalLayers ?? null,
        nozzleTemp: tel.nozzleTemp ?? null,
        nozzleTargetTemp: tel.nozzleTargetTemp ?? null,
        bedTemp: tel.bedTemp ?? null,
        bedTargetTemp: tel.bedTargetTemp ?? null,
        state: 'FINISHED',
        filament: tel.filament || null,
        connected: Boolean(bambuStatus.connected),
        completedAt: new Date(nowMs).toISOString(),
        collapseAt: new Date(completionUntilMs).toISOString(),
        observedAt: tel.observedAt || new Date(nowMs).toISOString(),
      };
      return bambuActivity;
    }

    if (completionUntilMs > nowMs && bambuActivity?.phase === 'completed') {
      return bambuActivity;
    }

    const activeMap = {
      PRINTING: 'printing',
      RUNNING: 'printing',
      PREPARING: 'preparing',
      PREPARE: 'preparing',
      HEATING: 'heating',
      PAUSED: 'paused',
      PAUSE: 'paused',
      FAILED: 'failed',
    };
    const phase = activeMap[cState] || null;
    if (!phase) {
      bambuActivity = null;
      return null;
    }

    const etaIso =
      typeof tel.remainingMinutes === 'number' && Number.isFinite(tel.remainingMinutes) && tel.remainingMinutes > 0
        ? new Date(nowMs + tel.remainingMinutes * 60_000).toISOString()
        : null;

    bambuActivity = {
      active: true,
      phase,
      printerName: bambuStatus.name || 'Bambu Lab A1',
      jobId: tel.jobId || null,
      jobName: tel.jobName || null,
      progressPercent: typeof tel.progressPercent === 'number' ? tel.progressPercent : null,
      remainingMinutes: typeof tel.remainingMinutes === 'number' ? tel.remainingMinutes : null,
      etaIso,
      layer: tel.layer ?? null,
      totalLayers: tel.totalLayers ?? null,
      nozzleTemp: tel.nozzleTemp ?? null,
      nozzleTargetTemp: tel.nozzleTargetTemp ?? null,
      bedTemp: tel.bedTemp ?? null,
      bedTargetTemp: tel.bedTargetTemp ?? null,
      state: cState,
      filament: tel.filament || null,
      connected: Boolean(bambuStatus.connected && bambuStatus.adapterState !== 'stale'),
      completedAt: null,
      collapseAt: null,
      observedAt: tel.observedAt || new Date(nowMs).toISOString(),
    };
    return bambuActivity;
  }

  function getActivities() {
    const nowMs = nowFn();
    if (bambuActivity && bambuActivity.phase === 'completed' && completionUntilMs > 0 && nowMs >= completionUntilMs) {
      bambuActivity = null;
      completionUntilMs = 0;
    }
    return {
      bambu: bambuActivity ? { ...bambuActivity } : null,
      updatedAt: new Date(nowMs).toISOString(),
    };
  }

  function clearBambuCompletion() {
    if (bambuActivity?.phase === 'completed') {
      bambuActivity = null;
      completionUntilMs = 0;
    }
  }

  return {
    updateBambu: buildBambuActivity,
    getActivities,
    clearBambuCompletion,
  };
}

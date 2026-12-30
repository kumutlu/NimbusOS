import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createActivityService, COMPLETION_HOLD_MS } from '../src/services/activityService.js';
import { mapCanonicalBambuState, parseBambuReport } from '../src/services/adapters/bambuAdapter.js';
import { createEventEngine } from '../src/services/eventEngine.js';
import { createNotificationService, NOTIFICATION_RETENTION_MS } from '../src/services/notificationService.js';
import { createPreferencesService } from '../src/services/preferencesService.js';
import { evaluateBambuTransition } from '../src/services/notificationRules.js';

test('parseBambuReport maps canonical states, jobId, filament and explicit runout safely', () => {
  assert.equal(mapCanonicalBambuState('RUNNING'), 'PRINTING');
  assert.equal(mapCanonicalBambuState('PREPARE', { nozzleTarget: 220, nozzleTemp: 60 }), 'HEATING');
  assert.equal(mapCanonicalBambuState('PREPARE', { nozzleTarget: 220, nozzleTemp: 220 }), 'PREPARING');
  assert.equal(mapCanonicalBambuState('PAUSE'), 'PAUSED');
  assert.equal(mapCanonicalBambuState('FINISH'), 'FINISHED');
  assert.equal(mapCanonicalBambuState('FAILED'), 'FAILED');
  assert.equal(mapCanonicalBambuState('IDLE'), 'IDLE');

  const rep = parseBambuReport({
    print: {
      gcode_state: 'RUNNING',
      mc_percent: 64,
      mc_remaining_time: 38,
      layer_num: 120,
      total_layer_num: 200,
      subtask_id: 'job-abc-123',
      subtask_name: 'Bracket.3mf',
      vt_tray: { tray_type: 'PLA', tray_color: '00AAFFFF' },
      print_error: 0x07008001,
    },
  });
  assert.equal(rep.canonicalState, 'PRINTING');
  assert.equal(rep.jobId, 'job-abc-123');
  assert.equal(rep.filament.type, 'PLA');
  assert.equal(rep.filament.color, '#00AAFF');
  assert.equal(rep.filamentRunout, true);
});

test('bambu lifecycle: cold start silent, started, remaining once per job, disconnect NOT completion, confirmed finish once', () => {
  const rules = { enabled: true, notifyStarted: true, notifyCompleted: true, notifyPaused: true, notifyFailed: true, notifyOffline: true, notifyOnline: true, remainingThresholds: [5, 10, 15], customRemainingMin: 20, offlineGraceSec: 90 };
  let t = 1_700_000_000_000;

  // Cold start already FINISHED -> ZERO historical alert!
  const cold = evaluateBambuTransition({}, {
    connected: true, adapterState: 'live',
    telemetry: { canonicalState: 'FINISHED', jobId: 'old-job', jobName: 'Old.3mf', progressPercent: 100, remainingMinutes: 0 },
  }, rules, t);
  assert.equal(cold.notifications.length, 0);
  assert.equal(cold.completedEvent, false);

  // Start new print -> print started alert
  t += 15_000;
  const started = evaluateBambuTransition(cold.nextState, {
    connected: true, adapterState: 'live',
    telemetry: { canonicalState: 'PRINTING', jobId: 'job-1', jobName: 'Holder.3mf', progressPercent: 5, remainingMinutes: 45 },
  }, rules, t);
  assert.equal(started.notifications.length, 1);
  assert.equal(started.notifications[0].titleEn, 'Print started');

  // Remaining hits 14 min -> fires 15m AND 20m reminders once
  t += 30_000;
  const rem1 = evaluateBambuTransition(started.nextState, {
    connected: true, adapterState: 'live',
    telemetry: { canonicalState: 'PRINTING', jobId: 'job-1', jobName: 'Holder.3mf', progressPercent: 75, remainingMinutes: 14 },
  }, rules, t);
  assert.equal(rem1.notifications.length, 2);

  // Still 13 min -> MUST NOT duplicate 15m/20m reminder
  t += 30_000;
  const rem2 = evaluateBambuTransition(rem1.nextState, {
    connected: true, adapterState: 'live',
    telemetry: { canonicalState: 'PRINTING', jobId: 'job-1', jobName: 'Holder.3mf', progressPercent: 78, remainingMinutes: 13 },
  }, rules, t);
  assert.equal(rem2.notifications.length, 0);

  // Disconnect during printing -> NEVER triggers completion!
  t += 10_000;
  const disc1 = evaluateBambuTransition(rem2.nextState, {
    connected: false, adapterState: 'stale',
    telemetry: { canonicalState: 'PRINTING', jobId: 'job-1', progressPercent: 78, remainingMinutes: 0 },
  }, rules, t);
  assert.equal(disc1.completedEvent, false);
  assert.equal(disc1.notifications.length, 0); // within 90s grace period

  // Offline past grace -> offline warning (still NO completion!)
  t += 100_000;
  const disc2 = evaluateBambuTransition(disc1.nextState, { connected: false, adapterState: 'error', telemetry: null }, rules, t);
  assert.equal(disc2.completedEvent, false);
  assert.equal(disc2.notifications[0].titleEn, 'Bambu Lab A1 is offline');

  // Reconnect + confirmed FINISHED -> online + Print completed!
  t += 20_000;
  const fin = evaluateBambuTransition(disc2.nextState, {
    connected: true, adapterState: 'live',
    telemetry: { canonicalState: 'FINISHED', jobId: 'job-1', jobName: 'Holder.3mf', progressPercent: 100, remainingMinutes: 0 },
  }, rules, t);
  assert.equal(fin.completedEvent, true);
  assert.ok(fin.notifications.some((n) => n.titleEn === 'Print completed'));

  // Duplicate FINISHED packet for same job -> ZERO duplicate alert
  t += 15_000;
  const dup = evaluateBambuTransition(fin.nextState, {
    connected: true, adapterState: 'live',
    telemetry: { canonicalState: 'FINISHED', jobId: 'job-1', jobName: 'Holder.3mf', progressPercent: 100, remainingMinutes: 0 },
  }, rules, t);
  assert.equal(dup.completedEvent, false);
  assert.equal(dup.notifications.length, 0);

  // Failed print alert
  const failStart = evaluateBambuTransition(dup.nextState, {
    connected: true, adapterState: 'live',
    telemetry: { canonicalState: 'PRINTING', jobId: 'job-2', jobName: 'Test.3mf', progressPercent: 10, remainingMinutes: 25 },
  }, rules, t + 10_000);
  const failed = evaluateBambuTransition(failStart.nextState, {
    connected: true, adapterState: 'live',
    telemetry: { canonicalState: 'FAILED', jobId: 'job-2', jobName: 'Test.3mf', progressPercent: 12, remainingMinutes: 0 },
  }, rules, t + 20_000);
  assert.ok(failed.notifications.some((n) => n.titleEn === 'Print failed'));
});

test('notificationService persists to disk, enforces 30-day retention, deduplicates, and isolates per-device read state', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nl-notif-'));
  let now = Date.parse('2026-12-30T07:00:00Z');
  try {
    const svc = createNotificationService({ stateDir: dir, nowFn: () => now });
    const n1 = await svc.add({ dedupeKey: 'k1', source: 'bambu-a1', category: 'printer', severity: 'success', titleEn: 'Done', titleTr: 'Bitti' }, { immediateSave: true });
    assert.ok(n1);
    const dup = await svc.add({ dedupeKey: 'k1', source: 'bambu-a1', category: 'printer', severity: 'success', titleEn: 'Done', titleTr: 'Bitti' });
    assert.equal(dup, null);

    // Old item past 30 days pruned
    await svc.add({
      dedupeKey: 'old', createdAt: new Date(now - NOTIFICATION_RETENTION_MS - 10_000).toISOString(),
      source: 'system', category: 'system', severity: 'info', titleEn: 'Old',
    }, { immediateSave: true });

    await svc.markRead(n1.id, 'tablet-kitchen');
    assert.equal(svc.getUnreadCount('tablet-kitchen'), 0);
    assert.equal(svc.getUnreadCount('tablet-office'), 1);

    await svc.flush();
    svc.close();

    // Reload from disk (simulates server restart)
    const svc2 = createNotificationService({ stateDir: dir, nowFn: () => now });
    assert.equal(svc2.list('tablet-office').items.length, 1);
    assert.equal(svc2.getUnreadCount('tablet-kitchen'), 0);
    assert.equal(svc2.getUnreadCount('tablet-office'), 1);
    svc2.close();
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('eventEngine persists mid-print state across server restart and holds completion capsule 15s', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nl-eng-'));
  let now = Date.parse('2026-12-30T07:00:00Z');
  try {
    const prefsSvc = createPreferencesService({ stateDir: dir });
    const notifSvc = createNotificationService({ stateDir: dir, nowFn: () => now });
    const actSvc = createActivityService({ nowFn: () => now });
    const eng1 = createEventEngine({ stateDir: dir, nowFn: () => now, notificationService: notifSvc, activityService: actSvc, preferencesService: prefsSvc });

    // Initialize idle
    await eng1.processBambuStatus({ connected: true, adapterState: 'live', telemetry: { canonicalState: 'IDLE' } });
    // Start print
    now += 5_000;
    await eng1.processBambuStatus({ connected: true, adapterState: 'live', telemetry: { canonicalState: 'PRINTING', jobId: 'j-restart', jobName: 'Box.3mf', progressPercent: 40, remainingMinutes: 30 } });
    await eng1.stop();
    await notifSvc.flush();
    notifSvc.close();

    // Simulate server restart mid-print
    const notifSvc2 = createNotificationService({ stateDir: dir, nowFn: () => now });
    const actSvc2 = createActivityService({ nowFn: () => now });
    const eng2 = createEventEngine({ stateDir: dir, nowFn: () => now, notificationService: notifSvc2, activityService: actSvc2, preferencesService: prefsSvc });
    now += 60_000;
    await eng2.processBambuStatus({ connected: true, adapterState: 'live', telemetry: { canonicalState: 'FINISHED', jobId: 'j-restart', jobName: 'Box.3mf', progressPercent: 100, remainingMinutes: 0 } });
    assert.equal(actSvc2.getActivities().bambu.phase, 'completed');
    assert.ok(notifSvc2.list('dev1').items.some((n) => n.titleEn === 'Print completed'));

    // After 15s completion hold, capsule collapses
    now += COMPLETION_HOLD_MS + 100;
    assert.equal(actSvc2.getActivities().bambu, null);
    await eng2.stop();
    notifSvc2.close();
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

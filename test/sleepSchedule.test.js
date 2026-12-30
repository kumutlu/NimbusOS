import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_WAKE_DURATION_MIN,
  SLEEP_PEEK_MS,
  WAKE_DURATION_OPTIONS_MIN,
  computeStayAwakeUntilMs,
  getLocalHour,
  getWakeDurationMs,
  isInSleepWindow,
  normalizeWakeDurationMin,
  shouldSleepNow,
} from '../public/sleepSchedule.js';

test('isInSleepWindow handles GMT (winter) 22:00-07:00 boundaries accurately', () => {
  assert.equal(getLocalHour(new Date('2026-12-29T00:05:00Z'), 'Europe/London'), 0);
  assert.equal(isInSleepWindow(new Date('2026-12-29T21:59:00Z'), 'Europe/London'), false);
  assert.equal(isInSleepWindow(new Date('2026-12-29T22:00:00Z'), 'Europe/London'), true);
  assert.equal(isInSleepWindow(new Date('2026-12-29T23:30:00Z'), 'Europe/London'), true);
  assert.equal(isInSleepWindow(new Date('2026-12-30T00:00:00Z'), 'Europe/London'), true);
  assert.equal(isInSleepWindow(new Date('2026-12-30T06:59:00Z'), 'Europe/London'), true);
  assert.equal(isInSleepWindow(new Date('2026-12-30T07:00:00Z'), 'Europe/London'), false);
  assert.equal(isInSleepWindow(new Date('2026-12-30T12:00:00Z'), 'Europe/London'), false);
});

test('isInSleepWindow handles BST (summer) Europe/London offset accurately', () => {
  assert.equal(isInSleepWindow(new Date('2026-07-15T20:59:00Z'), 'Europe/London'), false);
  assert.equal(isInSleepWindow(new Date('2026-07-15T21:00:00Z'), 'Europe/London'), true);
  assert.equal(isInSleepWindow(new Date('2026-07-16T05:59:00Z'), 'Europe/London'), true);
  assert.equal(isInSleepWindow(new Date('2026-07-16T06:00:00Z'), 'Europe/London'), false);
});

test('shouldSleepNow respects schedule toggle, temporary wake, and stayAwakeUntilMs', () => {
  const night = new Date('2026-12-29T22:15:00Z');
  const morning = new Date('2026-12-30T07:05:00Z');

  assert.equal(shouldSleepNow({ now: night, scheduleEnabled: true }), true);
  assert.equal(shouldSleepNow({ now: night, scheduleEnabled: false }), false);
  assert.equal(
    shouldSleepNow({ now: night, scheduleEnabled: true, peekUntilMs: night.getTime() + SLEEP_PEEK_MS }),
    false,
  );
  assert.equal(
    shouldSleepNow({ now: night, scheduleEnabled: true, peekUntilMs: night.getTime() }),
    true,
  );
  assert.equal(
    shouldSleepNow({
      now: night,
      scheduleEnabled: true,
      peekUntilMs: 0,
      stayAwakeUntilMs: night.getTime() + 60 * 60 * 1000,
    }),
    false,
  );
  assert.equal(shouldSleepNow({ now: morning, scheduleEnabled: true }), false);
});

test('wake duration helpers default to 5 minutes and validate options', () => {
  assert.equal(DEFAULT_WAKE_DURATION_MIN, 5);
  assert.deepEqual([...WAKE_DURATION_OPTIONS_MIN], [2, 5, 10, 15]);
  assert.equal(normalizeWakeDurationMin(10), 10);
  assert.equal(normalizeWakeDurationMin('2'), 2);
  assert.equal(normalizeWakeDurationMin(99), 5);
  assert.equal(normalizeWakeDurationMin('invalid'), 5);
  assert.equal(getWakeDurationMs(5), 5 * 60 * 1000);
});

test('computeStayAwakeUntilMs returns exact morning end in GMT and BST', () => {
  const gmtNight = new Date('2026-12-29T23:41:00Z');
  const gmtEnd = computeStayAwakeUntilMs(gmtNight, 'Europe/London');
  assert.equal(new Date(gmtEnd).toISOString(), '2026-12-30T07:00:00.000Z');

  const bstNight = new Date('2026-07-15T22:15:00Z'); // 23:15 BST
  const bstEnd = computeStayAwakeUntilMs(bstNight, 'Europe/London');
  assert.equal(new Date(bstEnd).toISOString(), '2026-07-16T06:00:00.000Z'); // 07:00 BST

  const daytime = new Date('2026-12-30T12:00:00Z');
  assert.equal(computeStayAwakeUntilMs(daytime, 'Europe/London'), 0);
});

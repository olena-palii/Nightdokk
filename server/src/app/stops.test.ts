import { expect, it } from 'vitest';
import { InvalidTransitionError } from '../core/errors.ts';
import type { ProviderEvent } from '../core/providers.ts';
import { StopKind } from '../core/session.ts';
import { later } from '../core/time.ts';
import { aSession, NOW } from '../test/samples.ts';
import {
  acknowledged,
  isStalled,
  progressChanges,
  requireCancellable,
  SessionArchivedError,
  stopChanges,
  stoppedBy,
  trackToolCalls,
  whileRunning,
} from './stops.ts';

const SECOND = 1000;
const MINUTE = 60 * SECOND;

it('each kind of stop has its message', () => {
  expect(StopKind.options.map((kind) => stoppedBy(kind).message)).toEqual([
    'The provider is signed out',
    'The time limit was reached',
    'The cost limit was reached',
    'No output for 20 minutes',
  ]);
});

it('a session is stalled after 20 quiet minutes without an open tool call', () => {
  const session = aSession({ state: 'running', last_activity_at: later(NOW, MINUTE), updated_at: NOW });
  expect(isStalled(session, later(NOW, 21 * MINUTE - 1), NOW)).toBe(false);
  expect(isStalled(session, later(NOW, 21 * MINUTE), NOW)).toBe(true);
  expect(isStalled(session, later(NOW, 21 * MINUTE), later(NOW, 2 * MINUTE))).toBe(false);
  expect(isStalled({ ...session, open_tool_calls: 1 }, later(NOW, 60 * MINUTE), NOW)).toBe(false);
  expect(isStalled({ ...session, last_activity_at: null }, later(NOW, 20 * MINUTE), NOW)).toBe(true);
});

it('only the current stop is acknowledged', () => {
  const session = aSession({ state: 'failed', stop_count: 2, stop: { number: 2, kind: 'stalled' } });
  expect(acknowledged(session, 2).stop).toEqual({ number: 2, kind: 'stalled', acknowledged: true });
  expect(() => acknowledged(session, 1)).toThrow("Stop 1 is not the session's current stop");
  expect(() => acknowledged(aSession(), 1)).toThrow("Stop 1 is not the session's current stop");
});

const EVENTS: [ProviderEvent, number][] = [
  [{ kind: 'tool_call', name: 'Bash', running: true }, 3],
  [{ kind: 'tool_call', name: 'Bash', running: false }, 2],
  [{ kind: 'tool_result', count: 1 }, 1],
  [{ kind: 'tool_result', count: 5 }, 0],
  [{ kind: 'completed' }, 2],
];

it.each(EVENTS)('open tool calls are counted: %j', (event, open) => {
  expect(trackToolCalls(aSession({ state: 'running', open_tool_calls: 2 }), event).open_tool_calls).toBe(open);
});

it('a condition of a running session does not hold for another state', () => {
  const still = whileRunning(({ open_tool_calls }) => open_tool_calls === 0);
  expect(still(aSession({ state: 'running' }))).toBe(true);
  expect(still(aSession({ state: 'running', open_tool_calls: 1 }))).toBe(false);
  expect(still(aSession({ state: 'provisioning' }))).toBe(false);
});

it('an ended or archived session cannot be cancelled', () => {
  expect(() => requireCancellable(aSession({ state: 'running' }))).not.toThrow();
  expect(() => requireCancellable(aSession({ state: 'completed' }))).toThrow(InvalidTransitionError);
  expect(() => requireCancellable(aSession({ state: 'completed', archived_at: NOW }))).toThrow(SessionArchivedError);
});

it('a new state sets its times', () => {
  const now = later(NOW, MINUTE);
  const waiting = aSession({ state: 'waiting_input', last_activity_at: NOW, open_tool_calls: 2 });
  const running = { state: 'running', updated_at: now, last_activity_at: now, open_tool_calls: 0, started_at: now, finished_at: null };
  expect(progressChanges(waiting, 'running', now)).toEqual(running);
  expect(progressChanges({ ...waiting, started_at: NOW }, 'running', now).started_at).toBe(NOW);
  const failed = { state: 'failed', updated_at: now, last_activity_at: NOW, open_tool_calls: 2, started_at: null, finished_at: now };
  expect(progressChanges(waiting, 'failed', now)).toEqual(failed);
});

it('only a stop counts as one, and every other change keeps the last', () => {
  const session = aSession({ state: 'failed', stop_count: 3, stop: { number: 3, kind: 'stalled', acknowledged: true } });
  expect(stopChanges(session, 'broken')).toEqual({ error_message: 'broken', stop_count: 3, stop: session.stop });
  expect(stopChanges(session, null)).toEqual({ error_message: null, stop_count: 3, stop: session.stop });
  const stop = { number: 4, kind: 'cost_limit', acknowledged: false };
  expect(stopChanges(session, { kind: 'cost_limit', message: 'Too much' })).toEqual({ error_message: 'Too much', stop_count: 4, stop });
});

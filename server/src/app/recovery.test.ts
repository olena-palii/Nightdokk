import { expect, it } from 'vitest';
import { create } from '../core/model.ts';
import { Recovery, type Session } from '../core/session.ts';
import { later, millisecondsBetween, type Time } from '../core/time.ts';
import { LimitWindow } from '../core/usage.ts';
import { ReadingWorld } from '../test/readingWorld.ts';
import { aSession, NOW } from '../test/samples.ts';
import { holdForConnection, holdForLearnedReset, holdForProblem, refusedWithoutResetAt } from './recovery.ts';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const hit = async (world: ReadingWorld, ...lines: string[]): Promise<string> => (await world.read('id', ...lines)).state;

function heldFor({ session, world }: ReadingWorld): number {
  if (session.paused_limit === null) throw new Error('The session does not wait');
  return millisecondsBetween(world.now, session.paused_limit.resume_at);
}

function resume(world: ReadingWorld): void {
  world.pass(heldFor(world));
  world.goOn();
}

function useUp(world: ReadingWorld, resets_at: Time, fields: Partial<LimitWindow> = {}): void {
  const window = { provider: 'codex', account_id: 'default', window_kind: '7d', remaining_pct: 0, resets_at } as const;
  world.records.limits.upsertLimit(create(LimitWindow, { ...window, source: 'rate_limit_signal', updated_at: world.world.now, ...fields }));
}

it('a transient error is retried three times with a growing delay', async () => {
  const world = new ReadingWorld();
  const delays: number[] = [];
  for (let retry = 0; retry < 3; retry += 1) {
    expect(await hit(world, 'flaky')).toBe('paused_limit');
    delays.push(heldFor(world));
    resume(world);
  }
  expect(delays).toEqual([10 * SECOND, 30 * SECOND, 90 * SECOND]);
  expect(await hit(world, 'flaky')).toBe('failed');
  expect(world.session).toMatchObject({ stop: null, error_message: 'The provider failed 4 times: Overloaded' });
});

it('a turn limit continues once, also after progress', async () => {
  const world = new ReadingWorld();
  expect(await hit(world, 'turns')).toBe('paused_limit');
  expect(heldFor(world)).toBe(0);
  resume(world);
  expect(await hit(world, 'progress', 'turns')).toBe('failed');
  expect(world.session.error_message).toBe('The turn limit was reached again: Too many turns');
});

it.each(['flaky', 'turns'])('a new turn has its retries back: %s', async (line) => {
  const world = new ReadingWorld();
  for (let retry = 0; retry < (line === 'flaky' ? 3 : 1); retry += 1) {
    await hit(world, line);
    resume(world);
  }
  expect(await hit(world, 'wait')).toBe('waiting_input');
  world.goOn({ recovery: create(Recovery, {}) });
  expect(await hit(world, line)).toBe('paused_limit');
});

it.each(['unknown reset', 'quota'])('an unknown reset is tried every hour and never fails: %s', async (line) => {
  const world = new ReadingWorld();
  expect(await hit(world, 'unknown reset')).toBe('paused_limit');
  for (let tried = 0; tried < 2; tried += 1) {
    expect(heldFor(world)).toBe(HOUR);
    resume(world);
    expect(await hit(world, line)).toBe('paused_limit');
  }
});

it.each([
  ['quota', ['5h'], 6 * MINUTE],
  ['week used up', ['7d'], 2 * DAY],
  ['model used up', [], 2 * DAY],
])('a refusal is saved for the window that is used up: %s', async (line, windows, wait) => {
  const world = new ReadingWorld();
  expect(await hit(world, line)).toBe('paused_limit');
  expect(heldFor(world)).toBe(wait);
  const saved = world.records.limits.listLimits();
  expect(saved.map(({ window_kind, remaining_pct }) => [window_kind, remaining_pct])).toEqual(windows.map((window) => [window, 0]));
});

it('hourly tries end when the reset becomes known', async () => {
  const world = new ReadingWorld();
  await hit(world, 'unknown reset');
  resume(world);
  useUp(world, later(world.world.now, 3 * HOUR));
  useUp(world, later(world.world.now, 9 * HOUR), { provider: 'claude' });
  useUp(world, later(world.world.now, 2 * HOUR), { window_kind: '5h' });
  expect(await hit(world, 'unknown reset')).toBe('paused_limit');
  expect(heldFor(world)).toBe(3 * HOUR + MINUTE);
  resume(world);
  const tried = world.session.recovery.limit_reset;
  expect(await hit(world, 'quota')).toBe('failed');
  expect(world.session.error_message).toBe(`The usage limit was reached again without progress after ${String(tried)}`);
});

it('a known reset that did not help is followed by hourly tries, and is not forgotten', async () => {
  const world = new ReadingWorld();
  await hit(world, 'quota');
  resume(world);
  expect(await hit(world, 'unknown reset')).toBe('paused_limit');
  expect(heldFor(world)).toBe(HOUR);
  resume(world);
  expect(await hit(world, 'quota')).toBe('failed');
});

it('progress forgets that the reset was unknown', async () => {
  const world = new ReadingWorld();
  await hit(world, 'unknown reset');
  resume(world);
  await hit(world, 'progress', 'flaky');
  expect(world.session.recovery).toEqual(create(Recovery, { retries: 1, problem: { kind: 'retrying', error: 'Overloaded' } }));
});

it('the same reset is never resumed twice, unless there was progress', async () => {
  const world = new ReadingWorld();
  expect(await hit(world, 'quota')).toBe('paused_limit');
  resume(world);
  expect(await hit(world, 'progress', 'quota')).toBe('paused_limit');
  resume(world);
  expect(await hit(world, 'quota')).toBe('failed');
});

it('progress gives the retries back', async () => {
  const world = new ReadingWorld();
  for (let retry = 0; retry < 3; retry += 1) {
    await hit(world, 'flaky');
    resume(world);
  }
  expect(await hit(world, 'progress', 'flaky')).toBe('paused_limit');
});

it.each(['flaky', 'quota', 'unknown reset'])('a retryable error before a session id fails the session: %s', async (line) => {
  const failed = await new ReadingWorld().read(line);
  expect(failed).toMatchObject({ state: 'failed', error_message: 'The provider reported no session to resume' });
});

it('an overloaded session tries after two, five and then every fifteen minutes', async () => {
  const world = new ReadingWorld();
  for (const minutes of [2, 5, 15, 15]) {
    expect(await hit(world, 'overloaded')).toBe('paused_limit');
    expect(heldFor(world)).toBe(minutes * MINUTE);
    expect(world.session.recovery.problem).toEqual({ kind: 'overloaded', error: 'The provider is overloaded' });
    expect(refusedWithoutResetAt(world.session.recovery)).toBe(world.world.now);
    resume(world);
  }
});

it('an overload while the limit is known to be used up waits for its reset', async () => {
  const world = new ReadingWorld();
  useUp(world, later(world.world.now, 3 * HOUR));
  await hit(world, 'overloaded');
  expect(heldFor(world)).toBe(3 * HOUR + MINUTE);
  expect(world.session.recovery).toMatchObject({ overloads: 0, problem: null });
  expect(world.records.signIns.getPace('codex').overloaded_at).toBeNull();
  expect(refusedWithoutResetAt(world.session.recovery)).toBeNull();
});

it('an old number does not turn an overload into a used up limit', async () => {
  const world = new ReadingWorld();
  useUp(world, later(world.world.now, 100 * HOUR), { source: 'provider_telemetry' });
  world.pass(2 * HOUR + SECOND);
  await hit(world, 'overloaded');
  expect(heldFor(world)).toBe(2 * MINUTE);
});

it('an hourly wait moves to the reset that became known, and no other wait does', async () => {
  const world = new ReadingWorld();
  await hit(world, 'overloaded');
  const { limits } = world.records;
  const { now } = world.world;
  expect(holdForLearnedReset(limits, world.session, now)).toBeNull();
  useUp(world, later(now, 2 * DAY), { remaining_pct: 1, source: 'provider_telemetry' });
  expect(holdForLearnedReset(limits, world.session, now)).toBeNull();
  const reset = later(now, 20 * MINUTE);
  useUp(world, reset, { updated_at: later(now, SECOND) });
  const recovery = create(Recovery, { limit_reset: reset });
  expect(holdForLearnedReset(limits, world.session, now)).toEqual({ kind: 'hold', resume_at: later(reset, MINUTE), recovery });
  world.goOn();
  expect(holdForLearnedReset(limits, world.session, now)).toBeNull();
  await hit(world, 'flaky');
  expect(holdForLearnedReset(limits, world.session, now)).toBeNull();
});

const known = (recovery: Partial<Recovery> = {}): Session =>
  aSession({ provider_session_id: 'provider-id', recovery: create(Recovery, recovery) });

it('tries without progress come less often and never end', () => {
  let session = known();
  const delays: number[] = [];
  for (let tried = 0; tried < 2000; tried += 1) {
    const held = holdForConnection(session, 'Could not connect', NOW);
    if (held.kind === 'fail') throw new Error(held.message);
    delays.push(millisecondsBetween(NOW, held.resume_at));
    session = known(held.recovery);
  }
  expect(delays.slice(0, 6)).toEqual([0, 1, 2, 4, 8, 15].map((minutes) => minutes * MINUTE));
  expect(new Set(delays.slice(6))).toEqual(new Set([15 * MINUTE]));
});

it('an outage of Podman is checked every half minute and forgets the stops from outside', () => {
  const held = holdForProblem(known({ outside_stops: 2, retries: 1 }), 'gone', { now: NOW, isAvailable: false });
  const recovery = create(Recovery, { retries: 1, problem: { kind: 'node_unavailable', error: 'gone' } });
  expect(held).toEqual({ kind: 'hold', resume_at: later(NOW, 30 * SECOND), recovery });
  expect(holdForProblem(aSession(), 'gone', { now: NOW, isAvailable: false })).toEqual({
    kind: 'fail',
    message: 'Podman stopped before the provider reported a session to resume: gone',
  });
});

it('a session that cannot resume is tried six more times with a growing delay', () => {
  const delays = [];
  let session = known({ outside_stops: 2 });
  for (let held = holdForProblem(session, 'no image', { now: NOW, isAvailable: true }); ;) {
    if (held.kind === 'fail') {
      expect(held.message).toBe('The session could not resume 7 times: no image');
      break;
    }
    delays.push(millisecondsBetween(NOW, held.resume_at) / MINUTE);
    expect(held.recovery).toMatchObject({ outside_stops: 2, problem: { kind: 'retrying', error: 'no image' } });
    session = known(held.recovery);
    held = holdForProblem(session, 'no image', { now: NOW, isAvailable: true });
  }
  expect(delays).toEqual([1, 2, 4, 8, 16, 32]);
});

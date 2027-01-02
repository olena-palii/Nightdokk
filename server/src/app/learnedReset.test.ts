import { expect, it, vi } from 'vitest';
import { millisecondsBetween, later, type Time } from '../core/time.ts';
import { HOUR, LimitWorld, MINUTE, SECOND } from '../test/limitWorld.ts';
import { NO_CONNECTION } from './sessionLaunches.ts';

const WEEK_ENDS = 48 * HOUR;

class Waiting extends LimitWorld {
  readonly began: Time = this.inner.world.now;

  learn(resetsAfter: number, remaining_pct = 0): void {
    this.inner.reading.records.limits.upsertLimit({
      provider: this.session.provider,
      account_id: 'default',
      window_kind: '7d',
      remaining_pct,
      resets_at: later(this.began, resetsAfter),
      source: 'provider_telemetry',
      updated_at: this.inner.world.now,
    });
  }

  lookAt(passed: number): Promise<string> {
    return this.tickAfter(millisecondsBetween(this.inner.world.now, later(this.began, passed)));
  }

  get resumesAfter(): number | null {
    const { paused_limit } = this.session;
    return paused_limit === null ? null : millisecondsBetween(this.began, paused_limit.resume_at);
  }
}

async function waiting(): Promise<Waiting> {
  const world = new Waiting();
  await world.startAndRead('unknown reset');
  expect([world.session.state, world.resumesAfter]).toEqual(['paused_limit', HOUR]);
  return world;
}

it.each([
  ['later than the next try', WEEK_ENDS],
  ['earlier than the next try', 20 * MINUTE],
] as const)('an hourly wait moves to the reset that became known: %s', async (_, resetsAfter) => {
  const world = await waiting();
  world.learn(resetsAfter);
  expect(await world.lookAt(10 * SECOND)).toBe('paused_limit');
  expect(world.resumesAfter).toBe(resetsAfter + MINUTE);
  expect(world.session.recovery).toMatchObject({ limit_reset: later(world.began, resetsAfter), next_limit_try: null });
  expect(await world.lookAt(resetsAfter + MINUTE - SECOND)).toBe('paused_limit');
  expect(await world.lookAt(resetsAfter + MINUTE)).toBe('running');
});

it('a reset that becomes known when the hour is over still counts', async () => {
  const world = await waiting();
  world.learn(WEEK_ENDS);
  expect(await world.lookAt(HOUR)).toBe('paused_limit');
  expect(world.resumesAfter).toBe(WEEK_ENDS + MINUTE);
});

it('a window with something left keeps the hourly try', async () => {
  const world = await waiting();
  world.learn(WEEK_ENDS, 1);
  expect(await world.lookAt(HOUR - SECOND)).toBe('paused_limit');
  expect(world.resumesAfter).toBe(HOUR);
  expect(await world.lookAt(HOUR)).toBe('running');
});

it('a learned reset replaces an earlier note of a lost connection', async () => {
  const world = await waiting();
  await world.inner.reading.holds.noteProblem(world.session, NO_CONNECTION);
  expect(world.problem).toBe('no_connection');
  world.learn(WEEK_ENDS);
  await world.lookAt(HOUR);
  expect(world.resumesAfter).toBe(WEEK_ENDS + MINUTE);
  expect(world.problem).toBeNull();
});

it('a wait for something else is left alone', async () => {
  const world = await waiting();
  expect(await world.lookAt(HOUR)).toBe('running');
  await world.read('flaky');
  const due = world.resumesAfter;
  expect(due).toBeGreaterThan(HOUR + SECOND);
  world.learn(WEEK_ENDS);
  await world.lookAt(HOUR + SECOND);
  expect(world.resumesAfter).toBe(due);
});

it.each(['cancel', 'archive'] as const)('a session that ended meanwhile is not paused again: %s', async (act) => {
  const world = await waiting();
  const stale = world.session;
  world.inner.service[act](stale.id);
  const ended = await world.inner.runJobs();
  expect(ended).toMatchObject(act === 'cancel' ? { state: 'cancelled' } : { archived_at: world.began });
  world.learn(WEEK_ENDS);
  vi.spyOn(world.inner.records.sessions, 'listResumableSessions').mockReturnValue([stale]);
  await world.lookAt(10 * SECOND);
  expect(world.session).toEqual(ended);
  expect(world.errors).toEqual([]);
});

it('an agent that already continued is not paused again', async () => {
  const world = await waiting();
  const stale = world.session;
  expect(await world.lookAt(HOUR)).toBe('running');
  const running = world.session;
  world.learn(WEEK_ENDS);
  vi.spyOn(world.inner.records.sessions, 'listResumableSessions').mockReturnValue([stale]);
  await world.lookAt(HOUR);
  expect(world.session).toEqual(running);
});

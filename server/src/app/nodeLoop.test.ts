import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { timeOf } from '../core/time.ts';
import { LimitWorld } from '../test/limitWorld.ts';
import { RecoveryWorld } from '../test/recoveryWorld.ts';
import { ID } from '../test/samples.ts';
import { NodeLoop } from './nodeLoop.ts';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const DAY = 24 * 60 * MINUTE;
const AFTER_THE_LOOK = ['actions', 'sessions', 'database'];
const WITH_PODMAN = ['branches', 'runs', 'checks', 'unneeded', 'finished'];
const ALL = [...AFTER_THE_LOOK, ...WITH_PODMAN];

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
});
afterEach(() => void vi.useRealTimers());

function aLoop() {
  const began: string[] = [];
  const broken = new Set<string>();
  const node = { isRecovered: true, isDown: false, look: vi.fn(() => Promise.resolve()) };
  const during = new Map<string, () => void>();
  const kept = { isComplete: true };
  const job = (name: string) => (): Promise<void> => {
    began.push(name);
    during.get(name)?.();
    return broken.has(name) ? Promise.reject(new Error(`${name} failed`)) : Promise.resolve();
  };
  const log = { info: vi.fn(), warning: vi.fn(), error: vi.fn() };
  const scheduler = { tick: vi.fn(job('sessions')), restartSilence: vi.fn() };
  const loop = new NodeLoop({
    nodeId: 'node',
    nodes: { look: node.look, isRecovered: () => node.isRecovered, isDown: () => node.isDown },
    scheduler,
    retention: { run: () => job('database')().then(() => ({ ...kept })) },
    fetches: { fetchAll: job('branches') },
    moveRuns: job('runs'),
    localChecks: { tick: job('checks') },
    waitingActions: { carryOutWaiting: () => void job('actions')().catch(() => undefined) },
    cleanup: { stopUnneeded: job('unneeded'), removeFinished: job('finished') },
    clock: { now: () => timeOf(new Date()) },
    log,
  });
  const stopping = new AbortController();
  const pass = async (milliseconds: number, each = SECOND): Promise<void> => {
    for (let passed = 0; passed < milliseconds; passed += each) {
      vi.setSystemTime(Date.now() + each);
      await loop.runDue(stopping.signal);
    }
  };
  const count = (name: string): number => began.filter((each) => each === name).length;
  return { loop, began, broken, node, during, kept, log, scheduler, stopping, pass, count };
}

it('says when it has looked for the first time', async () => {
  const { loop, node, stopping } = aLoop();
  const answered = Promise.withResolvers<undefined>();
  node.look.mockReturnValue(answered.promise);
  const said = vi.fn();
  void loop.firstLook.then(said);
  const running = loop.run(stopping.signal);
  await vi.advanceTimersByTimeAsync(0);
  expect(said).not.toHaveBeenCalled();
  answered.resolve(undefined);
  await loop.firstLook;
  stopping.abort();
  await running;
});

it.each([
  [5000, 5000],
  [60_000, 10_000],
])('a stop waits for a look that takes %i ms for %i ms', async (takes, waits) => {
  const { loop, node, stopping, began } = aLoop();
  node.look.mockImplementation(() => new Promise<void>((resolve) => setTimeout(resolve, takes)));
  const ended = vi.fn();
  const running = loop.run(stopping.signal).then(ended);
  await vi.advanceTimersByTimeAsync(0);
  expect(node.look).toHaveBeenCalledExactlyOnceWith('node');
  stopping.abort();
  await vi.advanceTimersByTimeAsync(waits - 1);
  expect(ended).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  await running;
  expect(began).toEqual([]);
});

it('each job runs as often as it has to, one after another', async () => {
  const { loop, began, node, stopping, pass, count } = aLoop();
  await loop.runDue(stopping.signal);
  expect(began).toEqual(ALL);
  await pass(60 * MINUTE);
  const counted = ALL.map((name) => [name, count(name)]);
  expect(Object.fromEntries(counted)).toEqual({
    sessions: 3601,
    database: 1,
    branches: 3601,
    runs: 3601,
    checks: 3601,
    actions: 361,
    unneeded: 361,
    finished: 2,
  });
  expect(node.look).toHaveBeenCalledTimes(361);
});

it('nothing but the database is kept until the node has recovered', async () => {
  const { loop, began, node, stopping, scheduler } = aLoop();
  Object.assign(node, { isRecovered: false, isDown: true });
  await loop.runDue(stopping.signal);
  expect(began).toEqual(['database']);
  expect(scheduler.restartSilence).not.toHaveBeenCalled();
});

it('the database is kept every day while Podman is down, and then every job runs', async () => {
  const { loop, began, node, stopping, scheduler, pass, count } = aLoop();
  node.isDown = true;
  await loop.runDue(stopping.signal);
  await pass(2 * DAY, DAY);
  expect(count('database')).toBe(3);
  expect(new Set(began)).toEqual(new Set(['sessions', 'database']));
  expect(scheduler.restartSilence).toHaveBeenCalledTimes(3);
  expect(scheduler.tick).toHaveBeenLastCalledWith({ isDown: true });
  node.isDown = false;
  await pass(SECOND);
  expect(new Set(began)).toEqual(new Set(ALL));
  expect(scheduler.restartSilence).toHaveBeenCalledTimes(3);
  expect(scheduler.tick).toHaveBeenLastCalledWith({ isDown: false });
});

it('a job that fails does not hold back the others', async () => {
  const { began, broken, log, pass, count } = aLoop();
  for (const name of ALL) broken.add(name);
  await pass(6 * MINUTE, 30 * SECOND);
  expect(new Set(began)).toEqual(new Set(ALL));
  expect(count('database')).toBe(2);
  expect(log.error).toHaveBeenCalledWith('Retention scheduler tick failed', expect.any(Error));
});

it('the database is kept again after five minutes when something was left', async () => {
  const { kept, loop, stopping, pass, count } = aLoop();
  kept.isComplete = false;
  await loop.runDue(stopping.signal);
  await pass(5 * MINUTE - SECOND);
  expect(count('database')).toBe(1);
  kept.isComplete = true;
  await pass(SECOND);
  expect(count('database')).toBe(2);
  await pass(60 * MINUTE);
  expect(count('database')).toBe(2);
});

it('a clock that was set back delays no job', async () => {
  const { loop, began, node, kept, stopping, pass, count } = aLoop();
  kept.isComplete = false;
  await loop.runDue(stopping.signal);
  vi.setSystemTime(Date.now() - 60 * MINUTE);
  await loop.runDue(stopping.signal);
  expect(began).toEqual([...ALL, ...ALL]);
  expect(node.look).toHaveBeenCalledTimes(2);
  await pass(9 * SECOND);
  expect([node.look.mock.calls.length, count('actions'), count('unneeded')]).toEqual([2, 2, 2]);
  await pass(SECOND);
  expect([node.look.mock.calls.length, count('actions'), count('unneeded')]).toEqual([3, 3, 3]);
});

it.each(ALL.slice(0, -1))('no job begins after a stop during %s', async (name) => {
  const { loop, began, during, stopping } = aLoop();
  during.set(name, () => stopping.abort());
  await loop.runDue(stopping.signal);
  expect(began.at(-1)).toBe(name);
});

function aLoopWithSessions(world = new LimitWorld()) {
  const { inner } = world;
  const { podman, clock, log, cleanup } = inner.world;
  const { watch, fetches } = new RecoveryWorld(inner);
  const loop = new NodeLoop({
    nodeId: ID,
    nodes: watch,
    scheduler: world.scheduler,
    retention: { run: () => Promise.resolve({ isComplete: true }) },
    fetches,
    moveRuns: () => Promise.resolve(),
    localChecks: { tick: () => Promise.resolve() },
    waitingActions: inner.waitingActions,
    cleanup,
    clock,
    log,
  });
  const round = (): Promise<void> => loop.runDue(new AbortController().signal);
  const pass = async (milliseconds: number, each: number): Promise<void> => {
    for (let passed = 0; passed < milliseconds; passed += each) {
      world.pass(each);
      await round();
    }
  };
  return { world, podman, round, pass };
}

it.each([2, 18, 45])('an outage of %i minutes does not count as silence', async (outage) => {
  const { world, podman, pass } = aLoopWithSessions();
  await world.start();
  await pass(MINUTE, 30 * SECOND);
  podman.isAvailable = false;
  await pass(outage * MINUTE, 30 * SECOND);
  podman.isAvailable = true;
  await pass(19 * MINUTE, 30 * SECOND);
  expect(world.session.state).toBe('running');
  await pass(2 * MINUTE, 30 * SECOND);
  expect(world.session.state).toBe('failed');
});

it('a cancel that did not work is tried again at every look, also by the next server, until the agent is stopped', async () => {
  const { world, podman, round } = aLoopWithSessions();
  const { inner } = world;
  await world.start();
  const ofAgent = (): boolean => podman.running(world.session.id).length > 0;
  podman.isAvailable = false;
  inner.requests.cancel(world.session.id);
  await inner.runJobs();
  await round();
  expect(world.session).toMatchObject({ state: 'running', cancelling: true });

  world.restart();
  const next = aLoopWithSessions(world);
  const stop = vi.spyOn(inner.world.stops, 'carryOut');
  const tries = async (): Promise<number> => {
    await next.pass(10 * SECOND, SECOND);
    await inner.runJobs();
    return stop.mock.calls.length;
  };
  expect(await tries()).toBe(0);
  podman.isAvailable = true;
  stop.mockRejectedValue(new Error('the stop failed'));
  const first = await tries();
  expect(first).toBeGreaterThan(0);
  expect(await tries()).toBe(first + 1);
  expect([world.session.state, ofAgent()]).toEqual(['running', true]);
  stop.mockRestore();
  await tries();
  expect([world.session.state, ofAgent()]).toEqual(['cancelled', false]);
});

it('Podman is asked every ten seconds while readers wait for it', async () => {
  const { world, podman, round, pass } = aLoopWithSessions();
  const { reading } = world.inner;
  for (const session of [undefined, world.another(8), world.another(9)]) await world.start(session);
  vi.spyOn(reading.output, 'hasEnded').mockReturnValue(true);
  await round();
  world.pass(10 * SECOND);
  let asked = 0;
  Object.defineProperty(podman, 'isAvailable', { configurable: true, get: () => ((asked += 1), false) });
  for (let second = 0; second < 100; second += 1) {
    await round();
    await reading.runJobs();
    world.pass(SECOND);
  }
  const ofTenLooksWithTheirHeartbeats = 20;
  const ofThreeReaders = 3;
  expect(asked).toBe(ofTenLooksWithTheirHeartbeats + ofThreeReaders);
  expect(reading.waits).toEqual([]);
  Object.defineProperty(podman, 'isAvailable', { value: true });
  await pass(10 * SECOND, SECOND);
  expect(reading.jobs).toHaveLength(3);
});

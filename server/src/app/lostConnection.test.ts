import { expect, it, vi } from 'vitest';
import type { Session } from '../core/session.ts';
import { later, millisecondsBetween } from '../core/time.ts';
import { HOUR, LimitWorld, MINUTE, SECOND } from '../test/limitWorld.ts';
import { pretendProvider } from '../test/pretendProvider.ts';
import type { repeat } from './background.ts';
import { ConnectionWatch, KeepChecking } from './connectionWatch.ts';

const repeating = vi.hoisted(() => ({ by: null as typeof repeat | null }));

vi.mock(import('./background.ts'), async (original) => {
  const real = await original();
  return { ...real, repeat: (...given) => (repeating.by ?? real.repeat)(...given) };
});

const delayOf = (world: LimitWorld, { paused_limit }: Session): number | null =>
  paused_limit && millisecondsBetween(world.inner.world.now, paused_limit.resume_at);

async function lost(): Promise<LimitWorld> {
  const world = new LimitWorld();
  expect((await world.lose()).state).toBe('paused_limit');
  return world;
}

async function printedOnce(): Promise<LimitWorld> {
  const world = new LimitWorld();
  await world.start();
  expect(await world.readHalf('id')).not.toBeNull();
  return world;
}

const staySilent = (world: LimitWorld): Promise<string> => world.tickFor(22 * MINUTE, MINUTE);

const prompt = (world: LimitWorld): string => world.inner.commands.at(-1)?.at(-1) ?? '';

const keepChecking = (world: LimitWorld, connections: ConstructorParameters<typeof KeepChecking>[0]['connections']): KeepChecking =>
  new KeepChecking({ sessions: world.inner.records.sessions, connections, log: world.inner.world.log });

it('a lost connection waits a weekend and continues the same conversation', async () => {
  const world = await lost();
  expect(world.problem).toBe('no_connection');
  expect(await world.tickFor(60 * HOUR, HOUR)).toBe('paused_limit');
  expect(world.launched).toBe(1);
  world.connections.isDown = false;
  expect(await world.tickAfter(0)).toBe('running');
  expect(world.problem).toBeNull();
  expect(world.inner.commands.at(-1)?.slice(0, 3)).toEqual(['provider', '--resume', 'provider-id']);
  expect(prompt(world)).toContain('check whether your last commit, push');
});

it('it continues only once the connection has held', async () => {
  const world = await lost();
  world.connections.isDown = false;
  world.connections.isSteady = false;
  expect(await world.tickAfter(0)).toBe('paused_limit');
  expect(world.problem).toBe('no_connection');
  world.connections.isSteady = true;
  expect(await world.tickAfter(0)).toBe('running');
  expect(world.launched).toBe(2);
});

it('a brief wake at night starts no agent', async () => {
  const world = await lost();
  const { log } = world.inner.world;
  let asleep = 0;
  const start = world.inner.world.now;
  const jobs: (() => Promise<void>)[] = [];
  const watch = new ConnectionWatch({
    connection: { reaches: () => Promise.resolve(true) },
    providers: new Map([['codex', pretendProvider]]),
    clock: {
      now: () => world.inner.world.now,
      awakeSeconds: () => (millisecondsBetween(start, world.inner.world.now) - asleep) / SECOND,
    },
    spawn: (work) => void jobs.push(work),
    log,
  });
  world.watchWith(watch);
  const checks = keepChecking(world, watch);
  const beAwake = async (seconds: number): Promise<void> => {
    for (let second = 0; second < seconds; second += 1) {
      checks.tick();
      for (const job of jobs.splice(0)) await job();
      await world.scheduler.tick();
      world.pass(SECOND);
    }
  };
  for (let wake = 0; wake < 10; wake += 1) {
    world.pass(20 * MINUTE);
    asleep += 20 * MINUTE;
    await beAwake(45);
  }
  expect(world.launched).toBe(1);
  await beAwake(30);
  expect(world.launched).toBe(2);
});

it('a connection that breaks before the start keeps the session waiting', async () => {
  const world = await lost();
  const before = world.session;
  world.connections.isDown = false;
  world.inner.world.podman.pause = (label) => {
    if (label === 'create') world.connections.isSteady = false;
    return Promise.resolve('works');
  };
  await world.tickAfter(0);
  expect(world.session).toEqual(before);
  expect(world.launched).toBe(1);
  expect(world.inner.world.podman.calls).toContain('create');
});

it('a check without an answer at the start keeps the session waiting', async () => {
  const world = await lost();
  const before = world.session;
  world.connections.isDown = false;
  world.connections.isChecking = true;
  await world.tickAfter(0);
  expect(world.session).toEqual(before);
  expect(world.launched).toBe(1);
  expect(world.connections.looked).toEqual([]);
});

it('a break found by the look at the start keeps the session waiting', async () => {
  const world = await lost();
  world.connections.isDown = false;
  world.connections.duringLook = () => void (world.connections.isSteady = false);
  expect(await world.tickAfter(0)).toBe('paused_limit');
  expect(world.launched).toBe(1);
  expect(world.connections.looked).toEqual(['codex']);
});

it('progress makes the next wait short again', async () => {
  const world = await lost();
  world.connections.isDown = false;
  await world.tickAfter(0);
  expect(delayOf(world, await world.read('lost'))).toBe(MINUTE);
  await world.tickAfter(MINUTE);
  expect(delayOf(world, await world.read('tool', 'lost'))).toBe(0);
});

it('a usage limit waits for the connection too', async () => {
  const world = new LimitWorld();
  await world.startAndRead('quota');
  world.connections.isDown = true;
  await world.tickAfter(0);
  expect(world.problem).toBeNull();
  expect(await world.tickAfter(6 * MINUTE)).toBe('paused_limit');
  expect(world.problem).toBe('no_connection');
  world.connections.isDown = false;
  expect(await world.tickAfter(0)).toBe('running');
  expect(prompt(world)).toBe('Continue the previous task.');
});

it('a refusal right after a break fails and is never tried again', async () => {
  const world = new LimitWorld();
  await world.start();
  world.connections.brokeAt = later(world.inner.world.now, 24 * HOUR);
  expect((await world.read('id', 'reconnecting', 'broken')).state).toBe('failed');
  expect(await world.tickFor(3 * HOUR, HOUR)).toBe('failed');
  expect(world.launched).toBe(1);
});

it('a silent agent waits if the connection broke', async () => {
  const world = await printedOnce();
  world.connections.brokeAt = later(world.inner.world.now, MINUTE);
  world.connections.isSteady = false;
  expect(await staySilent(world)).toBe('paused_limit');
  expect(world.session).toMatchObject({
    stop: null,
    recovery: { problem: { kind: 'no_connection', error: 'No output after the connection was lost' } },
  });
  expect(world.inner.world.podman.running(world.session.id)).toEqual([]);
});

it('a silent agent waits if only the last look finds the break', async () => {
  const world = await printedOnce();
  world.connections.duringLook = () => {
    world.connections.brokeAt = world.inner.world.now;
    world.connections.isSteady = false;
  };
  expect(await staySilent(world)).toBe('paused_limit');
  expect(world.problem).toBe('no_connection');
});

it('a silent agent is not stopped while a check has no answer', async () => {
  const world = await printedOnce();
  world.connections.isChecking = true;
  expect(await staySilent(world)).toBe('running');
  world.connections.isChecking = false;
  expect(await staySilent(world)).toBe('failed');
});

it('a silent agent without a break stops as stalled', async () => {
  const world = await printedOnce();
  world.connections.brokeAt = later(world.inner.world.now, -MINUTE);
  expect(await staySilent(world)).toBe('failed');
  expect(world.session.stop?.kind).toBe('stalled');
});

it('a break before the last output is no reason to wait', async () => {
  const world = new LimitWorld();
  await world.start();
  world.connections.brokeAt = later(world.inner.world.now, MINUTE);
  world.pass(2 * MINUTE);
  expect(await world.readHalf('id')).not.toBeNull();
  expect(await staySilent(world)).toBe('failed');
  expect(world.session.stop?.kind).toBe('stalled');
});

it('a session that no longer runs does not wait for the connection', async () => {
  const world = new LimitWorld();
  const ended = await world.startAndRead('done');
  expect(ended.state).toBe('completed');
  await world.inner.reading.holds.waitForConnection(ended.id, () => true);
  expect(world.session).toEqual(ended);
});

it.each(['cancel', 'archive'] as const)('a waiting session can be ended: %s', async (end) => {
  const world = await lost();
  world.inner.service[end](world.session.id);
  await world.inner.runJobs();
  world.connections.isDown = false;
  await world.tickFor(3 * HOUR, HOUR);
  expect(world.session.state).toBe(end === 'cancel' ? 'cancelled' : 'paused_limit');
  expect(world.session.archived_at !== null).toBe(end === 'archive');
  expect(world.launched).toBe(1);
});

it('a cancel before the start wins', async () => {
  const world = await lost();
  world.connections.isDown = false;
  const { stops } = world.inner.world;
  vi.spyOn(world.connections, 'holds').mockImplementationOnce(() => {
    stops.acceptCancel(world.session.id);
    return true;
  });
  await world.tickAfter(0);
  expect(world.session.cancelling).toBe(true);
  await stops.carryOut(world.session.id);
  expect(world.session.state).toBe('cancelled');
  expect(world.launched).toBe(1);
});

it.each(['acceptCancel', 'acceptArchive'] as const)('a cancel or archive during the last look starts no agent: %s', async (close) => {
  const world = await lost();
  world.connections.isDown = false;
  world.connections.duringLook = () => world.inner.world.stops[close](world.session.id);
  await world.tickAfter(0);
  expect(world.session.cancelling || world.session.archiving).toBe(true);
  expect(world.connections.looked).toEqual(['codex']);
  expect(world.launched).toBe(1);
});

it('the reason changes from podman to the connection', async () => {
  const world = await lost();
  const { podman } = world.inner.world;
  world.connections.isDown = false;
  podman.isAvailable = false;
  await world.tickAfter(0, { isDown: true });
  expect(world.problem).toBe('node_unavailable');
  world.connections.isDown = true;
  await world.tickAfter(MINUTE, { isDown: true });
  expect(world.problem).toBe('node_unavailable');
  podman.isAvailable = true;
  await world.tickAfter(0);
  expect(world.problem).toBe('no_connection');
});

it('a usage limit names the connection until it has held', async () => {
  const world = new LimitWorld();
  await world.startAndRead('quota');
  world.connections.isSteady = false;
  expect(await world.tickAfter(6 * MINUTE)).toBe('paused_limit');
  expect(world.problem).toBe('no_connection');
});

it.each([null, 'acceptCancel', 'acceptArchive'] as const)(
  'a usage limit names the connection when the last look refuses: %s',
  async (close) => {
    const world = new LimitWorld();
    await world.startAndRead('quota');
    world.connections.duringLook = () => {
      world.connections.isSteady = false;
      if (close !== null) world.inner.world.stops[close](world.session.id);
    };
    await world.tickAfter(6 * MINUTE);
    expect(world.session.cancelling || world.session.archiving).toBe(close !== null);
    expect(world.problem).toBe(close === null ? 'no_connection' : null);
    expect(world.launched).toBe(1);
  },
);

it('the clocks are noted right before each start', async () => {
  const world = new LimitWorld();
  await world.start();
  expect(world.connections.started).toEqual(['codex']);
  await world.read('id', 'lost');
  world.connections.isSteady = false;
  await world.tickAfter(0);
  expect(world.connections.started).toEqual(['codex']);
  world.connections.isSteady = true;
  await world.tickAfter(0);
  expect(world.connections.started).toEqual(['codex', 'codex']);
});

it('a waiting session survives a restart of Nightdokk', async () => {
  const world = await lost();
  world.connections.isDown = false;
  world.restart();
  expect(await world.tickAfter(0)).toBe('running');
  expect(prompt(world)).toContain('cut off');
});

it('only providers with open work are checked', async () => {
  const world = new LimitWorld();
  const checks = keepChecking(world, world.connections);
  checks.tick();
  expect([...world.connections.checked]).toEqual([]);
  await world.start();
  checks.tick();
  expect([...world.connections.checked]).toEqual(['codex']);
  await world.read('id', 'lost');
  world.connections.checked.clear();
  checks.tick();
  expect([...world.connections.checked]).toEqual(['codex']);
});

it('a failed start after a break still tells the agent to check', async () => {
  const world = await lost();
  world.connections.isDown = false;
  world.broken.add(world.session.id);
  await world.tickAfter(0);
  expect(world.problem).toBe('retrying');
  world.broken.clear();
  expect(await world.tickAfter(MINUTE)).toBe('running');
  expect(prompt(world)).toContain('cut off');
});

it('the checks go on every second after one fails', async () => {
  const world = new LimitWorld();
  const waits: number[] = [];
  repeating.by = async (milliseconds, _, look) => {
    waits.push(milliseconds);
    await look();
    await look();
  };
  let looks = 0;
  const check = (): void => {
    looks += 1;
    if (looks === 1) throw new Error('no sockets left');
  };
  await keepChecking(world, { check }).run(new AbortController().signal);
  expect(waits).toEqual([SECOND]);
  expect(looks).toBe(2);
  expect(world.errors).toEqual(['The connections could not be checked']);
});

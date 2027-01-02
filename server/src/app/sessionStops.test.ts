import { expect, it } from 'vitest';
import {
  ContainerNotStoppedError,
  InvalidTransitionError,
  NodeTimeoutError,
  NodeUnavailableError,
  SessionIsClosingError,
} from '../core/errors.ts';
import type { Ending } from '../core/endings.ts';
import { changeSession, type Session } from '../core/session.ts';
import { sql } from '../database/sql.ts';
import type { Outcome } from '../test/orders.ts';
import { aWorld, type SessionWorld } from '../test/sessionWorld.ts';
import { stoppedBy, whileRunning } from './stops.ts';

const BLOCKED = { hosts: [{ host: 'example.com', count: 1 }], more_hosts: 0 };
const always = (): boolean => true;

const refuse = (world: SessionWorld, label: string): void => {
  world.podman.pause = (called) => Promise.resolve(called === label ? 'refused' : 'works');
};
const answer = (world: SessionWorld): void => {
  world.podman.pause = () => Promise.resolve('works');
};

function stopsWhen(world: SessionWorld, label: string): { reached: Promise<unknown>; goOn: (outcome: Outcome) => void } {
  const reached = Promise.withResolvers<undefined>();
  const gate = Promise.withResolvers<Outcome>();
  world.podman.pause = (called) => {
    if (called !== label) return Promise.resolve('works');
    reached.resolve(undefined);
    return gate.promise;
  };
  return { reached: reached.promise, goOn: (outcome) => gate.resolve(outcome) };
}

const stopCalls = (world: SessionWorld): number => world.podman.calls.filter((call) => call === 'stop c1').length;

const stall = (world: SessionWorld): Promise<Session> => world.stops.end(world.session.id, stoppedBy('stalled'), whileRunning(always));

it.each([
  ['once', 1, 'cancelled'],
  ['twice', 2, 'running'],
])('a cancel tries once more to stop the container: refused %s', async (_, failures, state) => {
  const world = aWorld('running');
  let refused = 0;
  world.podman.pause = (label) => {
    if (label !== 'stop c1' || refused === failures) return Promise.resolve('works');
    refused += 1;
    return Promise.resolve('refused');
  };
  const cancelled = world.cancel();
  if (state === 'running') await expect(cancelled).rejects.toThrow('The container did not stop: stop c1 failed');
  else await cancelled;
  expect(world.stored().state).toBe(state);
});

it('a cancel says so when podman does not answer', async () => {
  const world = aWorld('running');
  world.podman.isAvailable = false;
  await expect(world.cancel()).rejects.toThrow(NodeUnavailableError);
  expect(world.stored()).toMatchObject({ state: 'running', cancelling: true });
  world.podman.isAvailable = true;
  expect((await world.cancel()).state).toBe('cancelled');
});

it('a cancel whose stops time out can be sent again', async () => {
  const world = aWorld('running');
  world.podman.pause = (label) => (label === 'stop c1' ? Promise.reject(new NodeTimeoutError()) : Promise.resolve('works'));
  await expect(world.cancel()).rejects.toThrow(NodeUnavailableError);
  expect(stopCalls(world)).toBe(2);
  expect(world.podman.running(world.session.id)).toEqual(['c1']);
  answer(world);
  expect((await world.cancel()).state).toBe('cancelled');
  expect(world.podman.running(world.session.id)).toEqual([]);
});

it('a repeated cancel releases the network that could not be released before', async () => {
  const world = aWorld('running');
  world.podman.pause = (label) => Promise.resolve(label === 'list' ? 'works' : 'refused');
  await expect(world.cancel()).rejects.toThrow(ContainerNotStoppedError);
  expect(world.stored().state).toBe('running');
  answer(world);
  world.podman.blocked = BLOCKED;
  expect((await world.cancel()).state).toBe('cancelled');
  expect(world.eventKinds()).toContain('network_blocked');
});

it.each(['works', 'gone', 'refused'] as const)(
  'a cancel sent while the session is being stopped still wins: its stop %s',
  async (outcome) => {
    const world = aWorld('running');
    const { reached, goOn } = stopsWhen(world, 'stop c1');
    const stalled = stall(world);
    await reached;
    const cancelled = world.cancel();
    let refusals = outcome === 'refused' ? 1 : 0;
    world.podman.pause = (label) => {
      if (label !== 'stop c1' || refusals === 0) return Promise.resolve('works');
      refusals -= 1;
      return Promise.resolve('refused');
    };
    goOn(outcome);
    await stalled;
    expect((await cancelled).state).toBe('cancelled');
    expect(world.stored()).toMatchObject({ state: 'cancelled', stop: null });
    expect(world.podman.running(world.session.id)).toEqual([]);
    const retried = world.log.error.mock.calls.filter(([message]) => String(message).includes('is tried again'));
    expect(retried).toHaveLength(outcome === 'works' ? 0 : 1);
  },
);

it('a cancel whose work another cancel has just done succeeds', async () => {
  const world = aWorld('running');
  const { reached, goOn } = stopsWhen(world, 'stop c1');
  const first = world.cancel();
  await reached;
  const second = world.cancel();
  goOn('works');
  expect([(await first).state, (await second).state]).toEqual(['cancelled', 'cancelled']);
  expect(stopCalls(world)).toBe(1);
  expect(() => world.stops.acceptCancel(world.session.id)).toThrow(InvalidTransitionError);
});

it('a cancel already sent wins over a clean exit', async () => {
  const world = aWorld('running');
  expect(world.stops.acceptCancel(world.session.id)).toMatchObject({ isNew: true, session: { state: 'running', cancelling: true } });
  expect((await world.report('completed')).state).toBe('running');
  expect((await world.stops.carryOut(world.session.id)).state).toBe('cancelled');
  expect(stopCalls(world)).toBe(1);
  expect(world.actions()).toEqual(['cancel carried_out']);
});

it('a finished turn that waits for a cleanup is saved before a stall check', async () => {
  const world = aWorld('running');
  const cleaned = Promise.withResolvers<undefined>();
  const cleanup = world.stops.changeContainers(world.session.id, () => cleaned.promise);
  const both = [stall(world), world.report('completed')];
  cleaned.resolve(undefined);
  await Promise.all([cleanup, ...both]);
  expect(world.stored()).toMatchObject({ state: 'completed', stop: null });
  expect(world.actions()).toEqual(['end carried_out c1']);
});

it('a time limit stop ends the running session', async () => {
  const world = aWorld('running');
  const stopped = await world.stops.end(world.session.id, stoppedBy('time_limit'), whileRunning(always));
  expect(world.podman.calls).toEqual(['list', 'stop c1', 'release c1']);
  expect(stopped).toMatchObject({
    state: 'failed',
    error_message: 'The time limit was reached',
    stop: { number: 1, kind: 'time_limit', acknowledged: false },
  });
  expect(world.stored()).toEqual(stopped);
});

const ENDS: [Ending['state'], string][] = [
  ['waiting_input', 'end'],
  ['paused_limit', 'pause'],
  ['completed', 'end'],
  ['failed', 'failure'],
];

it.each(ENDS)('an end is kept over a restart and shown when its container has stopped: %s', async (state, kind) => {
  const world = aWorld('running');
  refuse(world, 'stop c1');
  expect(await world.report(state)).toMatchObject({ state: 'running', ending: true });
  expect(world.actions()).toEqual([`${kind} waiting c1`]);
  expect(world.log.error.mock.calls.at(-1)?.[0]).toBe(`The end of session ${world.session.id} is tried again`);
  world.restart();
  answer(world);
  world.podman.calls.length = 0;
  expect(world.stops.waitingSessions()).toEqual([world.session.id]);
  expect(await world.stops.carryOut(world.session.id)).toMatchObject({ state, ending: false });
  expect(world.actions()).toEqual([`${kind} carried_out c1`]);
  expect(stopCalls(world)).toBe(1);
  expect(world.podman.running(world.session.id)).toEqual([]);
});

it('a question is kept when its event expires before its container stops', async () => {
  const world = aWorld('running');
  refuse(world, 'stop c1');
  await world.report('waiting_input');
  const [asked] = world.records.events.listEvents(world.session.id);
  world.database.run(sql`DELETE FROM events`);
  answer(world);
  await world.stops.carryOut(world.session.id);
  expect(asked?.id).toBeGreaterThan(0);
  expect(world.stored()).toMatchObject({ state: 'waiting_input', question_id: asked?.id });
});

it('an end cut off after its container stopped still reports the refused hosts', async () => {
  const world = aWorld('running');
  world.podman.blocked = BLOCKED;
  const { reached } = stopsWhen(world, 'release c1');
  void world.report('completed');
  await reached;
  const stopped = world.podman.all.get('c1');
  if (stopped !== undefined) world.podman.all.set('c1', { ...stopped, network_open: false });
  world.restart();
  answer(world);
  expect((await world.stops.carryOut(world.session.id)).state).toBe('completed');
  expect(world.eventKinds().filter((kind) => kind === 'network_blocked')).toHaveLength(1);
});

it('a cancel replaces an end that waits', async () => {
  const world = aWorld('running');
  refuse(world, 'stop c1');
  await world.report('waiting_input');
  answer(world);
  expect(await world.cancel()).toMatchObject({ state: 'cancelled', question_id: null });
  expect(world.actions()).toEqual(['end replaced c1', 'cancel carried_out']);
});

it('a stalled stop keeps its reason over a restart', async () => {
  const world = aWorld('running');
  refuse(world, 'stop c1');
  expect((await stall(world)).state).toBe('running');
  world.restart();
  answer(world);
  await world.stops.carryOut(world.session.id);
  expect(world.stored()).toMatchObject({ state: 'failed', error_message: 'No output for 20 minutes', stop: { kind: 'stalled' } });
});

it('an archive keeps the state of a session that waits, cancels one that works, and compresses its log', async () => {
  const waiting = aWorld('waiting_input');
  expect(await waiting.archive()).toMatchObject({ state: 'waiting_input', archived_at: waiting.now, archiving: false });
  expect(waiting.compressed).toEqual([waiting.session.id]);
  expect(waiting.stops.acceptArchive(waiting.session.id).isNew).toBe(false);
  expect(() => waiting.stops.acceptCancel(waiting.session.id)).toThrow('The session is archived');
  const running = aWorld('running');
  expect(await running.archive()).toMatchObject({ state: 'cancelled', archived_at: running.now });
  const cancelled = aWorld('running');
  await cancelled.cancel();
  expect(cancelled.compressed).toEqual([]);
});

it('the end of a run and the archives of its sessions are saved together', () => {
  const world = aWorld('waiting_input');
  const fail = () => {
    throw new Error('not saved');
  };
  expect(() => world.stops.acceptArchives([world.session.id], fail)).toThrow('not saved');
  expect(() => world.stops.acceptArchives([world.session.id, 'unknown'], () => undefined)).toThrow('Session not found: unknown');
  expect(world.stored().archiving).toBe(false);
  expect(world.stops.acceptArchives([world.session.id], () => undefined)).toEqual([world.session.id]);
  expect(world.stops.acceptArchives([world.session.id], () => undefined)).toEqual([]);
  expect(world.stored()).toMatchObject({ archiving: true, question_id: null });
});

it('a change is saved only if the turn is free and the session is still the same', async () => {
  const world = aWorld('waiting_input');
  const rename = (title: string) => (session: Session) => {
    const renamed = changeSession(session, { title });
    world.records.sessions.updateSession(renamed);
    return renamed;
  };
  const { id } = world.session;
  expect(await world.stops.saveIfFree(id, () => false, rename('changed'))).toBe(false);
  expect(await world.stops.saveIfFree(id, always, rename('first'))).toBe(true);
  const gate = Promise.withResolvers<undefined>();
  const taken = world.stops.changeContainers(id, () => gate.promise);
  expect(await world.stops.saveIfFree(id, always, rename('second'))).toBe(false);
  const alone = world.stops.saveAlone(id, rename('alone'));
  expect(world.stored().title).toBe('first');
  gate.resolve(undefined);
  await taken;
  expect((await alone).title).toBe('alone');
  expect(world.stored().title).toBe('alone');
  world.stops.acceptCancel(id);
  expect(world.stops.saveIfStill(id, always, rename('third'))).toBe(false);
});

it('containers are neither changed nor stopped for others while the session is being closed', async () => {
  const world = aWorld('running');
  await world.stops.stopContainers(world.session.id, always);
  expect(world.podman.running(world.session.id)).toEqual([]);
  world.stops.acceptArchive(world.session.id);
  let changes = 0;
  await world.stops.changeContainers(world.session.id, () => Promise.resolve(void (changes += 1)));
  expect(changes).toBe(0);
  await expect(world.stops.stopContainers(world.session.id, always)).rejects.toThrow(SessionIsClosingError);
  world.restart();
  await world.stops.changeContainers(world.session.id, () => Promise.resolve(void (changes += 1)));
  expect(changes).toBe(0);
});

it.each(['cancel', 'archive'] as const)('after a %s the containers of the session can be changed and stopped again', async (close) => {
  const world = aWorld('running');
  await world[close]();
  let changes = 0;
  await world.stops.changeContainers(world.session.id, () => Promise.resolve(void (changes += 1)));
  expect(changes).toBe(1);
  await expect(world.stops.stopContainers(world.session.id, always)).resolves.toBe(true);
});

const stillEnded = ({ state, container_id }: Session): boolean => state === 'waiting_input' && container_id === 'c1';

it('a stop for others leaves a session alone that is no longer as it was', async () => {
  const world = aWorld('running');
  expect(await world.stops.stopContainers(world.session.id, () => false)).toBe(false);
  expect(world.podman.calls).toEqual([]);
  expect(world.podman.running(world.session.id)).toEqual(['c1']);
});

it('a stop for others that waited for a launch leaves the new agent alone', async () => {
  const world = aWorld('waiting_input');
  const { reached, goOn } = stopsWhen(world, 'start c2');
  const launch = world.launch();
  await reached;
  const stop = world.stops.stopContainers(world.session.id, stillEnded);
  goOn('works');
  expect((await launch).state).toBe('running');
  expect(await stop).toBe(false);
  expect(world.podman.running(world.session.id)).toEqual(['c2']);
});

it.each(['acceptCancel', 'acceptArchive'] as const)(
  'after a restart a stop for others still leaves the session to its %s',
  async (accept) => {
    const world = aWorld('waiting_input');
    const left = world.podman.add(world.session.id, { running: true, started: true });
    world.stops[accept](world.session.id);
    world.restart();
    await expect(world.stops.stopContainers(world.session.id, always)).rejects.toThrow(SessionIsClosingError);
    expect(world.podman.calls).toEqual([]);
    expect(world.podman.running(world.session.id)).toEqual([left]);
  },
);

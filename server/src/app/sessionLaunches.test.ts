import { expect, it, vi } from 'vitest';
import { NodeTimeoutError, NodeUnavailableError, ContainerNotStoppedError, UnsavedFailedStartError } from '../core/errors.ts';
import { inNewContext } from '../core/lock.ts';
import { StartRefusedError } from '../core/providers.ts';
import { changeSession, isClosing, type ResumeProblem, type Session } from '../core/session.ts';
import { later } from '../core/time.ts';
import type { Outcome } from '../test/orders.ts';
import { aWorld, type SessionWorld, type Situation, worldsOf } from '../test/sessionWorld.ts';
import { NO_CONNECTION } from './sessionLaunches.ts';

const LAUNCHES: Situation[] = ['provisioning', 'waiting_input', 'paused_limit'];
const RESUMES: Situation[] = ['waiting_input', 'paused_limit'];

const lastCreated = (world: SessionWorld): string =>
  `c${String(world.podman.calls.filter((call) => call === 'create').length + (world.session.container_id ? 1 : 0))}`;

function refuseToSave(world: SessionWorld, ...states: Session['state'][]): { stop: () => void } {
  const { sessions } = world.records;
  const update = sessions.updateSession.bind(sessions);
  const spy = vi.spyOn(sessions, 'updateSession').mockImplementation((session) => {
    if (states.includes(session.state)) throw new Error('database is locked');
    update(session);
  });
  return { stop: () => spy.mockRestore() };
}

function duringTheCall(world: SessionWorld, label: string, act: () => unknown): void {
  let isDone = false;
  world.podman.pause = async (called) => {
    if (called === label && !isDone) {
      isDone = true;
      await act();
    }
    return 'works';
  };
}

it.each(LAUNCHES)('a launch stops what an earlier one left, starts one agent and saves it: %s', async (situation) => {
  const world = aWorld(situation);
  world.podman.add(world.session.id, { started: true, running: true });
  const problem = { kind: 'overloaded', error: 'The provider is overloaded' } as const;
  const session = changeSession(world.session, {
    stream_line_offset: 7,
    recovery: { ...world.session.recovery, failed_resumes: 2, problem },
  });
  const launched = await world.launch({}, session);
  expect(launched).toMatchObject({ state: 'running', stream_line_offset: 0, paused_limit: null, question_id: null });
  expect(launched.recovery).toMatchObject({ failed_resumes: 0, problem: null });
  expect(world.stored()).toEqual(launched);
  expect(world.podman.running(world.session.id)).toEqual([launched.container_id]);
  expect(world.connections.noteStart.mock.calls).toEqual([['codex']]);
});

it.each(LAUNCHES)('a cancel before the last look starts no agent: %s', async (situation) => {
  const world = aWorld(situation);
  duringTheCall(world, 'create', () => world.stops.acceptCancel(world.session.id));
  expect(await world.launch()).toMatchObject({ state: situation, cancelling: true });
  expect(world.podman.starts.size).toBe(0);
  expect(world.connections.noteStart).not.toHaveBeenCalled();
  expect(world.stored().recovery.problem).toBeNull();
  expect((await world.stops.carryOut(world.session.id)).state).toBe('cancelled');
});

it.each(LAUNCHES)('a cancel while a container starts waits for it and stops it: %s', async (situation) => {
  const world = aWorld(situation);
  let cancelled: Promise<unknown> = Promise.resolve();
  duringTheCall(world, `start ${situation === 'provisioning' ? 'c1' : 'c2'}`, () => void (cancelled = inNewContext(() => world.cancel())));
  world.podman.blocked = { hosts: [{ host: 'example.com', count: 1 }], more_hosts: 0 };
  expect(await world.launch()).toMatchObject({ state: situation, cancelling: true });
  expect(await cancelled).toMatchObject({ state: 'cancelled' });
  expect(world.podman.calls.slice(-2)).toEqual([`stop ${lastCreated(world)}`, `release ${lastCreated(world)}`]);
  expect(world.podman.running(world.session.id)).toEqual([]);
  expect(world.eventKinds()).toContain('network_blocked');
});

it.each(LAUNCHES)('a launch keeps the state of a session whose cancel cannot stop it: %s', async (situation) => {
  const world = aWorld(situation);
  const agent = situation === 'provisioning' ? 'c1' : 'c2';
  let cancelled: Promise<unknown> = Promise.resolve();
  world.podman.pause = (label) => {
    if (label === `start ${agent}`) cancelled = inNewContext(() => world.cancel()).catch((error: unknown) => error);
    return label === `stop ${agent}` ? Promise.reject(new NodeTimeoutError()) : Promise.resolve('works');
  };
  await world.launch();
  expect(await cancelled).toBeInstanceOf(NodeUnavailableError);
  expect(world.stored()).toMatchObject({ state: situation, cancelling: true });
  world.podman.pause = () => Promise.resolve('works');
  expect((await world.cancel()).state).toBe('cancelled');
  expect(world.podman.running(world.session.id)).toEqual([]);
});

it.each(RESUMES.flatMap((situation) => (['acceptCancel', 'acceptArchive'] as const).map((close) => [situation, close] as const)))(
  'no container starts after the session was closed while the old one stops: %s, %s',
  async (situation, close) => {
    const world = aWorld(situation);
    duringTheCall(world, 'list', () => world.stops[close](world.session.id));
    expect(isClosing(await world.launch())).toBe(true);
    expect(world.podman.calls).not.toContain('create');
    const closed = await world.stops.carryOut(world.session.id);
    expect(isClosing(closed)).toBe(false);
    expect(closed.archived_at !== null).toBe(close === 'acceptArchive');
    expect(closed.state).toBe(close === 'acceptCancel' ? 'cancelled' : situation);
  },
);

it.each(RESUMES)('no container starts while a cancel is under way or after it: %s', async (situation) => {
  const world = aWorld(situation);
  duringTheCall(world, 'list', () => world.launch());
  expect((await world.cancel()).state).toBe('cancelled');
  expect((await world.launch()).state).toBe('cancelled');
  expect(world.podman.calls).not.toContain('create');
});

it.each(RESUMES)('the next launch stops a container that could be neither saved nor stopped: %s', async (situation) => {
  const world = aWorld(situation);
  const refused = refuseToSave(world, 'running');
  world.podman.pause = (label) => Promise.resolve(label === 'stop c2' ? 'refused' : 'works');
  await expect(world.launch()).rejects.toThrow('The container did not stop: stop c2 failed');
  expect(world.podman.running(world.session.id)).toEqual(['c2']);
  expect(world.log.error.mock.calls.at(-1)).toEqual([
    `The launch of session ${world.session.id} is not saved, and its agent is not stopped`,
    new Error('database is locked'),
  ]);
  refused.stop();
  world.podman.calls.length = 0;
  world.podman.blocked = { hosts: [{ host: 'example.com', count: 1 }], more_hosts: 0 };
  world.podman.pause = () => Promise.resolve('works');
  expect((await world.launch()).container_id).toBe('c3');
  expect(world.podman.running(world.session.id)).toEqual(['c3']);
  expect(world.podman.calls).toEqual(['list', 'stop c2', 'release c2', 'create', 'start c3']);
  expect(world.eventKinds().filter((kind) => kind === 'network_blocked')).toHaveLength(1);
});

it('an agent whose launch is not saved is stopped, and nothing else of the launch stays', async () => {
  const world = aWorld('waiting_input');
  const fail = () => {
    world.records.sessions.updateSession(changeSession(world.stored(), { title: 'half' }));
    throw new Error('the run is not saved');
  };
  await expect(world.launch({ saveWith: fail })).rejects.toThrow('the run is not saved');
  expect(world.podman.running(world.session.id)).toEqual([]);
  expect(world.stored()).toEqual(world.session);
});

it('the caller saves together with the launch, and not for a session that is being closed', async () => {
  const world = aWorld('waiting_input');
  const states: string[] = [];
  const saveWith = () => void states.push(world.stored().state);
  duringTheCall(world, 'start c2', () => world.stops.acceptArchive(world.session.id));
  await world.launch({ saveWith });
  expect(states).toEqual([]);
  const other = aWorld('waiting_input');
  await other.launch({ saveWith: () => void states.push(other.stored().state) });
  expect(states).toEqual(['waiting_input']);
});

it('a session that is no longer as the caller read it starts nothing', async () => {
  const world = aWorld('waiting_input');
  const read = world.session;
  await world.launch();
  world.podman.calls.length = 0;
  expect((await world.launch({}, read)).container_id).toBe('c2');
  expect(world.podman.calls).toEqual([]);
  const asked = await world.report('waiting_input');
  world.podman.calls.length = 0;
  expect(asked.state).toBe(read.state);
  expect(await world.launch({}, read)).toEqual(asked);
  expect(world.podman.calls).toEqual([]);
});

const SIGNED_OUT = { kind: 'signed_out', error: 'The provider is signed out' } as const;
function refuses(): boolean {
  throw new StartRefusedError(SIGNED_OUT);
}

const REFUSALS: [string, () => boolean, ResumeProblem][] = [
  ['its own reason', refuses, SIGNED_OUT],
  ['no reason', () => false, NO_CONNECTION],
];

it.each(REFUSALS)('a refused start names its problem and keeps the pause: %s', async (_, mayStart, problem) => {
  const world = aWorld('paused_limit');
  const left = await world.launch({ mayStart });
  expect(left).toMatchObject({ state: 'paused_limit', paused_limit: world.session.paused_limit });
  expect(left.recovery.problem).toEqual(problem);
  expect(world.stored()).toEqual(left);
  expect(world.podman.calls.slice(-2)).toEqual(['create', 'discard c2']);
});

it('a problem that has the same kind is not written again', async () => {
  const world = aWorld('paused_limit');
  const named = { kind: 'no_connection', error: 'Named before' } as const;
  const session = changeSession(world.session, { recovery: { ...world.session.recovery, problem: named } });
  world.records.sessions.updateSession(session);
  expect((await world.launch({ mayStart: () => false }, session)).recovery.problem).toEqual(named);
});

it('a failed start is saved, and not over a cancel', async () => {
  const world = aWorld('provisioning');
  const failed = await world.launches.failStart(world.session.id, 'no such image');
  expect(failed).toMatchObject({ state: 'failed', error_message: 'no such image' });
  const other = aWorld('provisioning');
  other.stops.acceptCancel(other.session.id);
  expect(await other.launches.failStart(other.session.id, 'no such image')).toMatchObject({ state: 'provisioning', cancelling: true });
  expect((await other.stops.carryOut(other.session.id)).state).toBe('cancelled');
});

async function loseAFailedStart(world: SessionWorld): Promise<void> {
  const refused = refuseToSave(world, 'failed');
  const lost = world.launches.failStart(world.session.id, 'no such image');
  await expect(lost).rejects.toThrow(new UnsavedFailedStartError('no such image'));
  refused.stop();
  expect(world.stored().state).toBe('provisioning');
}

it('a failed start is saved once the database accepts it', async () => {
  const world = aWorld('provisioning');
  await loseAFailedStart(world);
  const refused = refuseToSave(world, 'failed');
  await world.launches.failedStarts.saveAgain();
  await world.launches.failedStarts.saveAgain();
  expect(world.stored().state).toBe('provisioning');
  const warning = `Session ${world.session.id} is still not saved as failed: database is locked`;
  expect(world.log.warning.mock.calls).toEqual([[warning], [warning]]);
  refused.stop();
  await world.launches.failedStarts.saveAgain();
  expect(world.stored()).toMatchObject({ state: 'failed', error_message: 'no such image' });
  expect(world.eventKinds()).toEqual(['state_changed']);
  const read = vi.spyOn(world.records.sessions, 'getSession');
  await world.launches.failedStarts.saveAgain();
  expect(read).not.toHaveBeenCalled();
});

it('one failure that cannot be saved does not hold back another', async () => {
  const newWorld = worldsOf();
  const [first, second] = [newWorld('provisioning'), newWorld('provisioning')];
  second.launches = first.launches;
  for (const { session } of [first, second]) first.launches.failedStarts.noteUnsaved(session.id, 'no such image', new Error('locked'));
  const { sessions } = first.records;
  const update = sessions.updateSession.bind(sessions);
  vi.spyOn(sessions, 'updateSession').mockImplementation((session) => {
    if (session.id === first.session.id) throw new Error('database is locked');
    update(session);
  });
  await first.launches.failedStarts.saveAgain();
  expect([first.stored().state, second.stored().state]).toEqual(['provisioning', 'failed']);
});

it('a failed start waits while the turn is taken, and a cancelled session stays cancelled', async () => {
  const world = aWorld('provisioning');
  await loseAFailedStart(world);
  const gate = Promise.withResolvers<undefined>();
  const taken = world.stops.changeContainers(world.session.id, () => gate.promise);
  await world.launches.failedStarts.saveAgain();
  expect(world.stored().state).toBe('provisioning');
  gate.resolve(undefined);
  await taken;
  await world.cancel();
  world.log.warning.mockClear();
  await world.launches.failedStarts.saveAgain();
  expect(world.stored().state).toBe('cancelled');
  expect(world.log.warning).not.toHaveBeenCalled();
});

it('a pause that ends later keeps its time when the start fails', async () => {
  const world = aWorld('paused_limit');
  const session = changeSession(world.session, { paused_limit: { resume_at: later(world.now, 1000) } });
  world.records.sessions.updateSession(session);
  world.podman.pause = (label) => Promise.resolve(label === 'create' ? 'refused' : 'works');
  await expect(world.launch({}, session)).rejects.toThrow('create failed');
  expect(world.stored()).toEqual(session);
});

it.each(RESUMES)('a cancel stops a container that could be neither saved nor stopped: %s', async (situation) => {
  const world = aWorld(situation);
  const refused = refuseToSave(world, 'running');
  world.podman.pause = (label) => Promise.resolve(label === 'stop c2' ? 'refused' : 'works');
  await expect(world.launch()).rejects.toThrow(ContainerNotStoppedError);
  await expect(world.cancel()).rejects.toThrow(ContainerNotStoppedError);
  expect(world.stored().state).toBe(situation);
  refused.stop();
  world.podman.pause = () => Promise.resolve('works');
  world.podman.blocked = { hosts: [{ host: 'example.com', count: 1 }], more_hosts: 0 };
  expect((await world.cancel()).state).toBe('cancelled');
  expect(world.podman.running(world.session.id)).toEqual([]);
  expect(world.podman.calls.filter((call) => call === 'release c2')).toHaveLength(1);
  expect(world.eventKinds().filter((kind) => kind === 'network_blocked')).toHaveLength(1);
});

it('a failed start that is not saved leaves the session to a cancel that Podman holds up', async () => {
  const world = aWorld('provisioning');
  world.podman.add(world.session.id, { started: true, running: true });
  await loseAFailedStart(world);
  const during: string[] = [];
  world.podman.pause = async (label) => {
    if (label !== 'stop c1') return 'works';
    await inNewContext(() => world.launches.failedStarts.saveAgain());
    during.push(world.stored().state);
    return 'refused';
  };
  await expect(world.cancel()).rejects.toThrow(ContainerNotStoppedError);
  expect(during).toEqual(['provisioning', 'provisioning']);
  await world.launches.failedStarts.saveAgain();
  expect(world.stored()).toMatchObject({ state: 'provisioning', cancelling: true });
  world.podman.pause = () => Promise.resolve('works');
  expect((await world.cancel()).state).toBe('cancelled');
});

it('a start that fails after a cancel leaves the session to the cancel, also while Podman is off', async () => {
  const world = aWorld('provisioning');
  duringTheCall(world, 'create', () => {
    world.stops.acceptCancel(world.session.id);
    world.podman.isAvailable = false;
  });
  await expect(world.launch()).rejects.toThrow('Podman is not responding');
  expect(await world.launches.failStart(world.session.id, 'gone')).toMatchObject({ state: 'provisioning', cancelling: true });
  await expect(world.stops.carryOut(world.session.id)).rejects.toThrow('Podman is not responding');
  world.podman.isAvailable = true;
  expect((await world.stops.carryOut(world.session.id)).state).toBe('cancelled');
});

it('a lost failed start of another session is saved during a launch, which goes on', async () => {
  const newWorld = worldsOf();
  const [world, lost] = [newWorld('provisioning'), newWorld('provisioning')];
  const { failedStarts } = world.launches;
  for (const { session } of [world, lost]) failedStarts.noteUnsaved(session.id, 'no such image', new Error('locked'));
  const during: string[] = [];
  duringTheCall(world, 'create', async () => {
    await inNewContext(() => failedStarts.saveAgain());
    during.push(world.stored().state, lost.stored().state);
  });
  expect((await world.launch()).state).toBe('running');
  expect(during).toEqual(['provisioning', 'failed']);
});

it('a first start waits for Podman to answer, until it is cancelled', async () => {
  const world = aWorld('provisioning');
  const answers: Outcome[] = ['gone', 'gone', 'gone'];
  world.podman.pause = (label) => Promise.resolve(label === 'list' ? (answers.shift() ?? 'works') : 'works');
  expect((await world.launch()).state).toBe('running');
  const other = aWorld('provisioning');
  let looks = 0;
  other.podman.pause = (label) => {
    if (label !== 'list') return Promise.resolve('works');
    looks += 1;
    if (looks === 3) other.stops.acceptCancel(other.session.id);
    return Promise.resolve('gone');
  };
  await expect(other.launch()).rejects.toThrow(NodeUnavailableError);
  expect(looks).toBeLessThan(6);
  expect(other.podman.calls).not.toContain('create');
});

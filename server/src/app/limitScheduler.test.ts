import { expect, it, vi } from 'vitest';
import { StoppingError } from '../core/errors.ts';
import { later } from '../core/time.ts';
import { LineWorld } from '../test/lineWorld.ts';
import { HOUR, LimitWorld, MINUTE, SECOND } from '../test/limitWorld.ts';

const QUIET = 20 * MINUTE;
const UNTIL_RESET = 6 * MINUTE;

async function paused(): Promise<LimitWorld> {
  const world = new LimitWorld();
  expect((await world.startAndRead('quota')).state).toBe('paused_limit');
  return world;
}

async function endedWith(world: LimitWorld, code: number): Promise<string> {
  world.inner.reading.exitCode = code;
  const { state } = await world.read('id', 'progress');
  world.inner.reading.exitCode = 0;
  return state;
}

it('a failed resume does not hold back other sessions', async () => {
  const world = await paused();
  const healthy = world.another(3);
  await world.start(healthy);
  await world.reads(healthy, 'id', 'quota');
  world.broken.add(world.session.id);
  world.inner.reading.jobs.length = 0;
  await world.tickAfter(UNTIL_RESET);
  await world.tickAfter(0);
  expect(world.session.state).toBe('paused_limit');
  expect(world.stateOf(healthy)).toBe('running');
  expect(world.inner.reading.jobs).toHaveLength(1);
  expect(world.refused).toEqual([world.session.id]);
});

it('a resume that keeps failing waits longer and then fails the session', async () => {
  const world = await paused();
  world.broken.add(world.session.id);
  world.waitForResume();
  const delays: number[] = [];
  for (let number = 0; number < 6; number += 1) {
    await world.tickAfter(0);
    delays.push(world.waitForResume() / MINUTE);
  }
  await world.tickAfter(0);
  expect(delays).toEqual([1, 2, 4, 8, 16, 32]);
  expect(world.session).toMatchObject({ state: 'failed', error_message: 'The session could not resume 7 times: no such image' });
});

it('a successful resume starts the count again', async () => {
  const world = await paused();
  world.broken.add(world.session.id);
  world.waitForResume();
  await world.tickAfter(0);
  expect(world.session.recovery).toMatchObject({ failed_resumes: 1, problem: { kind: 'retrying', error: 'no such image' } });
  world.waitForResume();
  world.broken.clear();
  await world.tickAfter(0);
  expect(world.session).toMatchObject({ state: 'running', recovery: { failed_resumes: 0, problem: null } });
});

it('a session cancelled during a failing resume stays cancelled', async () => {
  const world = await paused();
  world.inner.signIns.noteStart.mockImplementation(() => {
    world.inner.service.cancel(world.session.id);
    throw new Error('no such image');
  });
  await world.tickAfter(UNTIL_RESET);
  expect((await world.inner.runJobs()).state).toBe('cancelled');
});

it('a stop of Nightdokk is not counted as a failed resume', async () => {
  const world = await paused();
  const before = world.session;
  world.pass(UNTIL_RESET);
  world.inner.starts.stop(60_000);
  await expect(world.scheduler.tick()).rejects.toBeInstanceOf(StoppingError);
  expect(world.session).toEqual(before);
});

it('a stalled session that cannot be stopped does not hold back the next', async () => {
  const world = new LimitWorld();
  const healthy = world.another(3);
  const stuck = await world.start();
  await world.start(healthy);
  world.inner.world.podman.pause = (label) => Promise.resolve(label === `stop ${stuck.container_id ?? ''}` ? 'refused' : 'works');
  await world.tickFor(21 * MINUTE, MINUTE);
  expect(world.session).toMatchObject({ state: 'running', ending: true });
  expect(world.stateOf(healthy)).toBe('failed');
});

it('an error while one session is stopped does not hold back the next', async () => {
  const world = new LimitWorld();
  const healthy = world.another(3);
  await world.start();
  await world.start(healthy);
  const { stops } = world.inner.world;
  const end = stops.end.bind(stops);
  vi.spyOn(stops, 'end').mockImplementation((id, ...rest) =>
    id === world.session.id ? Promise.reject(new Error('disk is full')) : end(id, ...rest),
  );
  await world.tickFor(21 * MINUTE, MINUTE);
  expect(world.session.state).toBe('running');
  expect(world.stateOf(healthy)).toBe('failed');
  expect(world.errors).toContain(`The limit scheduler skipped session ${world.session.id}`);
});

it('a paused session waits for podman and continues when it answers', async () => {
  const world = await paused();
  const { podman } = world.inner.world;
  world.inner.reading.jobs.length = 0;
  world.pass(UNTIL_RESET);
  podman.isAvailable = false;
  await world.tickFor(2 * HOUR);
  expect(world.session).toMatchObject({
    state: 'paused_limit',
    recovery: { failed_resumes: 0, problem: { kind: 'node_unavailable' } },
  });
  podman.isAvailable = true;
  expect(await world.tickAfter(30 * SECOND)).toBe('running');
  expect(world.session.recovery.problem).toBeNull();
  expect(world.inner.reading.jobs).toHaveLength(1);
});

it('a running session continues after podman was down', async () => {
  const world = new LimitWorld();
  await world.start();
  const { podman } = world.inner.world;
  expect(await world.readHalf('id')).not.toBeNull();
  podman.isAvailable = false;
  await world.inner.reading.holds.holdForProblem(world.session, new Error('log cut off'));
  expect(world.session).toMatchObject({ state: 'running', ending: true });

  podman.isAvailable = true;
  world.inner.waitingActions.carryOutWaiting();
  expect((await world.inner.runJobs()).state).toBe('paused_limit');
  expect(await world.tickAfter(30 * SECOND)).toBe('running');
  expect(podman.calls.filter((call) => call.startsWith('stop'))).toEqual(['stop c1']);
  expect(world.launched).toBe(2);
});

it('a session podman stopped before it could be resumed fails', async () => {
  const world = new LimitWorld();
  await world.start();
  const { podman } = world.inner.world;
  podman.isAvailable = false;
  await world.inner.reading.holds.holdForProblem(world.session, new Error('connection lost'));
  podman.isAvailable = true;
  world.inner.waitingActions.carryOutWaiting();
  const { state, error_message } = await world.inner.runJobs();
  expect([state, error_message]).toEqual(['failed', 'Podman stopped before the provider reported a session to resume: connection lost']);
});

it('a container whose start cannot be stored is stopped and counted', async () => {
  const world = await paused();
  vi.spyOn(world.inner.world.states, 'move').mockImplementation(() => {
    throw new Error('database is locked');
  });
  for (let number = 0; number < 3; number += 1) {
    world.waitForResume();
    await world.tickAfter(0);
  }
  expect(world.session.recovery.failed_resumes).toBe(3);
  const stops = world.inner.world.podman.calls.filter((call) => call.startsWith('stop ') && call !== 'stop c1');
  expect(stops).toEqual(['stop c2', 'stop c3', 'stop c4']);
  expect(world.inner.world.podman.running(world.session.id)).toEqual([]);
});

it('an error after the last attempt does not hold back other sessions', async () => {
  const world = await paused();
  world.broken.add(world.session.id);
  world.waitForResume();
  for (let number = 0; number < 6; number += 1) {
    await world.tickAfter(0);
    world.waitForResume();
  }
  const healthy = world.another(3);
  await world.start(healthy);
  await world.reads(healthy, 'id', 'unknown reset');
  world.waitForResume(healthy);
  const { holds } = world.inner.reading;
  const hold = holds.holdForProblem.bind(holds);
  vi.spyOn(holds, 'holdForProblem').mockImplementation(async (...given) => {
    await hold(...given);
    throw new Error('disk is full');
  });
  await world.tickAfter(0);
  expect(world.session.state).toBe('failed');
  expect(world.stateOf(healthy)).toBe('running');
});

it('silence while podman does not answer is not a stall', async () => {
  const world = new LimitWorld();
  await world.start();
  const { podman } = world.inner.world;
  podman.isAvailable = false;
  expect(await world.tickFor(30 * MINUTE, MINUTE)).toBe('running');
  podman.isAvailable = true;
  expect(await world.tickFor(5 * MINUTE, MINUTE)).toBe('running');
  expect(await world.tickFor(20 * MINUTE, MINUTE)).toBe('failed');
});

it.each([130, 137, 143])('a container stopped just before podman waits for podman: %i', async (code) => {
  const world = new LimitWorld();
  await world.start();
  const { podman } = world.inner.world;
  expect(await endedWith(world, code)).toBe('paused_limit');
  podman.isAvailable = false;
  await world.tickAfter(10 * SECOND);
  expect(world.problem).toBe('node_unavailable');
  podman.isAvailable = true;
  expect(await world.tickAfter(30 * SECOND)).toBe('running');
});

it('a container that keeps being stopped fails the session', async () => {
  const world = new LimitWorld();
  await world.start();
  for (let number = 0; number < 3; number += 1) {
    expect(await endedWith(world, 137)).toBe('paused_limit');
    world.waitForResume();
    expect(await world.tickAfter(0)).toBe('running');
  }
  expect(await endedWith(world, 137)).toBe('failed');
  expect(world.session.error_message).toBe('Container exit code: 137');
});

it('a stop explained by podman going away is not counted', async () => {
  const world = new LimitWorld();
  await world.start();
  const { podman } = world.inner.world;
  for (let number = 0; number < 4; number += 1) {
    expect(await endedWith(world, 143)).toBe('paused_limit');
    world.waitForResume();
    podman.isAvailable = false;
    await world.tickAfter(0);
    world.waitForResume();
    podman.isAvailable = true;
    await world.tickAfter(0);
  }
  expect(world.session.state).toBe('running');
});

it('podman answering again right after the check costs no attempt', async () => {
  const world = await paused();
  world.broken.add(world.session.id);
  world.waitForResume();
  for (let number = 0; number < 6; number += 1) {
    await world.tickAfter(0);
    world.waitForResume();
  }
  world.answers = () => {
    world.answers = () => true;
    return false;
  };
  await world.tickAfter(0);
  expect(world.session).toMatchObject({ state: 'paused_limit', recovery: { failed_resumes: 6 } });
  world.broken.clear();
  world.waitForResume();
  expect(await world.tickAfter(0)).toBe('running');
});

it('a turn silent for 20 minutes is stalled', async () => {
  const world = new LimitWorld();
  await world.start();
  await world.tickAfter(0);
  expect(await world.tickFor(QUIET - 30 * SECOND)).toBe('running');
  expect(await world.tickAfter(30 * SECOND)).toBe('failed');
  expect(world.session).toMatchObject({ error_message: 'No output for 20 minutes', stop: { kind: 'stalled' } });
});

it('a running tool call is never stalled', async () => {
  const world = new LimitWorld();
  await world.start();
  expect(await world.readHalf('id', 'tool')).not.toBeNull();
  expect(await world.tickFor(3 * HOUR)).toBe('running');
  expect(await world.readHalf('id', 'tool', 'tool done')).not.toBeNull();
  expect(await world.tickFor(QUIET)).toBe('failed');
});

it('a sleeping laptop does not stall a session', async () => {
  const world = new LimitWorld();
  await world.start();
  await world.tickAfter(0);
  expect(await world.tickAfter(HOUR)).toBe('running');
  expect(await world.tickFor(QUIET)).toBe('failed');
});

it('silence is counted from the moment the look was restarted', async () => {
  const world = new LimitWorld();
  await world.start();
  await world.tickFor(QUIET - 30 * SECOND);
  world.scheduler.restartSilence();
  expect(await world.tickFor(QUIET - 30 * SECOND)).toBe('running');
  expect(await world.tickFor(MINUTE)).toBe('failed');
});

it('output between the scan and the stop keeps the session running', async () => {
  const world = new LimitWorld();
  await world.start();
  await world.tickAfter(0);
  await world.tickFor(QUIET - 30 * SECOND);
  const arrived: unknown[] = [];
  world.duringLook = async () => void arrived.push(await world.outside(() => world.readHalf('id')));
  expect(await world.tickAfter(30 * SECOND)).toBe('running');
  expect(arrived).toHaveLength(1);
  expect(world.inner.world.podman.running(world.session.id)).toEqual(['c1']);
});

it('a new session, a reply and a resume each start one reader', async () => {
  const world = new LimitWorld();
  await world.start();
  expect(world.inner.reading.jobs).toHaveLength(1);
  expect(await world.runReaders('id', 'wait')).toBe('waiting_input');
  await world.inner.reply();
  expect(world.inner.reading.jobs).toHaveLength(1);
  expect(await world.runReaders('id', 'quota')).toBe('paused_limit');
  await world.tickAfter(UNTIL_RESET);
  expect(world.inner.reading.jobs).toHaveLength(1);
  expect(await world.runReaders('id', 'done')).toBe('completed');
  expect(world.launched).toBe(3);
});

it('a container that does not start gets no reader', async () => {
  const world = new LimitWorld();
  world.inner.world.podman.pause = (label) => Promise.resolve(label.startsWith('start') ? 'refused' : 'works');
  await expect(world.start()).rejects.toThrow('start c1 failed');
  await world.tickAfter(SECOND);
  expect(world.inner.reading.jobs).toEqual([]);
});

it('a session cancelled during its launch gets no reader', async () => {
  const world = new LimitWorld();
  world.inner.world.podman.pause = (label) => {
    if (label === 'create') world.inner.service.cancel(world.session.id);
    return Promise.resolve('works');
  };
  await world.start();
  expect((await world.inner.runJobs()).state).toBe('cancelled');
  await world.tickAfter(SECOND);
  expect(world.inner.reading.jobs).toEqual([]);
  expect(world.launched).toBe(0);
});

it('a workflow step whose reader finishes at once moves the run on', async () => {
  const line = new LineWorld();
  const run = await line.add();
  line.inner.reading.lines = ['done\n'];
  await line.inner.reading.runJobs();
  expect(line.step(run).state).toBe('completed');
  expect(line.statesOf([run])).toEqual(['running']);
  await line.tickQueue();
  expect(line.statesOf([run])).toEqual(['completed']);
});

it('a session without a reader is not silent until its reader had time', async () => {
  const world = new LimitWorld();
  await world.start();
  world.restart();
  const { podman } = world.inner.world;
  const { readers } = world.inner.reading;
  const startMissing = vi.spyOn(readers, 'startMissing').mockResolvedValue();
  await world.tickFor(45 * MINUTE);
  startMissing.mockRestore();
  await world.tickFor(19 * MINUTE);
  expect(podman.running(world.session.id)).toEqual(['c1']);
  expect(await world.runReaders('id', 'done')).toBe('completed');
});

it('a session whose late reader stays silent is stopped', async () => {
  const world = new LimitWorld();
  await world.start();
  world.restart();
  const startMissing = vi.spyOn(world.inner.reading.readers, 'startMissing').mockResolvedValue();
  await world.tickFor(45 * MINUTE);
  startMissing.mockRestore();
  await world.tickFor(21 * MINUTE);
  expect(world.session.stop?.kind).toBe('stalled');
});

it('no reader is started while the node is known to be down', async () => {
  const world = new LimitWorld();
  await world.start();
  world.restart();
  await world.tickAfter(SECOND, { isDown: true });
  expect(world.inner.reading.jobs).toHaveLength(0);
  await world.tickAfter(SECOND);
  expect(world.inner.reading.jobs).toHaveLength(1);
});

it('a failed start that could not be saved is saved at the next look', async () => {
  const world = new LimitWorld();
  world.broken.add(world.inner.world.session.id);
  const { states } = world.inner.world;
  const move = states.move.bind(states);
  const isFull = vi.spyOn(states, 'move').mockImplementation((session, wanted, reason) => {
    if (wanted === 'failed') throw new Error('disk is full');
    return move(session, wanted, reason);
  });
  await expect(world.start()).rejects.toThrow('not saved yet');
  expect(await world.tickAfter(SECOND)).toBe('provisioning');
  isFull.mockRestore();
  expect(await world.tickAfter(SECOND)).toBe('failed');
  expect(world.session.error_message).toBe('no such image');
});

it('the sessions of another node are left alone', async () => {
  const world = await paused();
  const { sessions } = world.inner.records;
  const list = sessions.listResumableSessions.bind(sessions);
  const onAnother = vi
    .spyOn(sessions, 'listResumableSessions')
    .mockImplementation(() => list().map((session) => ({ ...session, node_id: 'another' })));
  expect(await world.tickAfter(UNTIL_RESET)).toBe('paused_limit');
  onAnother.mockRestore();
  expect(await world.tickAfter(SECOND)).toBe('running');
});

it('a silent session of another node is not stopped', async () => {
  const world = new LimitWorld();
  await world.start();
  const { sessions } = world.inner.records;
  const list = sessions.listRunningSessions.bind(sessions);
  vi.spyOn(sessions, 'listRunningSessions').mockImplementation((...asked) =>
    list(...asked).map((session) => ({ ...session, node_id: 'another' })),
  );
  expect(await world.tickFor(QUIET + MINUTE, MINUTE)).toBe('running');
});

it('a session with a new container is not stopped for the silence of the old one', async () => {
  const world = new LimitWorld();
  await world.start();
  await world.tickAfter(0);
  await world.tickFor(QUIET - 30 * SECOND);
  world.duringLook = () => world.inner.records.sessions.updateSession({ ...world.session, container_id: 'another' });
  expect(await world.tickAfter(30 * SECOND)).toBe('running');
  expect(world.session).toMatchObject({ container_id: 'another', ending: false });
});

it('a problem is not noted for a session that has a new container', async () => {
  const world = await paused();
  const read = world.session;
  const { holds } = world.inner.reading;
  const found = { kind: 'no_connection', error: 'No connection' } as const;
  await holds.noteProblem({ ...read, container_id: 'old' }, found);
  expect(world.session).toEqual(read);
  await holds.noteProblem(read, found);
  expect(world.problem).toBe('no_connection');
});

it('the scheduler resumes an expired pause with a fresh offset', async () => {
  const world = await paused();
  expect(world.session.stream_line_offset).toBe(2);
  await world.tickAfter(UNTIL_RESET - SECOND);
  expect(world.session.state).toBe('paused_limit');
  await world.tickAfter(SECOND);
  expect(world.session).toMatchObject({ state: 'running', container_id: 'c2', stream_line_offset: 0 });
  expect(world.inner.commands.at(-1)).toEqual(['provider', '--resume', 'provider-id', 'Continue the previous task.']);
});

it('a limit does not bring an archived session back', async () => {
  const world = await paused();
  world.inner.service.archive(world.session.id);
  const archived = await world.inner.runJobs();
  expect(archived).toMatchObject({ state: 'paused_limit', archived_at: world.inner.world.now });
  await world.tickAfter(HOUR);
  expect(world.session).toEqual(archived);
  expect(world.launched).toBe(1);
});

it('a pause that changed since the look is not moved', async () => {
  const world = new LimitWorld();
  const read = await world.startAndRead('unknown reset');
  const { holds } = world.inner.reading;
  const moved = { kind: 'hold', resume_at: later(read.updated_at, HOUR), recovery: { ...read.recovery, next_limit_try: null } } as const;
  await holds.changePause({ ...read, recovery: { ...read.recovery, retries: 1 } }, moved);
  expect(world.session).toEqual(read);
  await holds.changePause({ ...read, paused_limit: { resume_at: read.updated_at } }, moved);
  expect(world.session).toEqual(read);
  await holds.changePause(read, moved);
  expect(world.session.paused_limit).toEqual({ resume_at: moved.resume_at });
});

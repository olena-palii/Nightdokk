import { expect, it } from 'vitest';
import { ExecutorFailedError, NodeUnavailableError, StoppingError } from '../core/errors.ts';
import { MAX_RETURNS } from '../core/runReturns.ts';
import { LOG, type MovingWorld, startedWorld } from '../test/movingWorld.ts';
import { NOW } from '../test/samples.ts';

const BROKEN = 'b'.repeat(40);
const FIXED = 'f'.repeat(40);

async function redWorld(conversation: string | null = 'provider-id'): Promise<{ world: MovingWorld; id: string }> {
  const found = await startedWorld();
  await found.world.endRound(found.id, false, { commit: BROKEN, conversation });
  return found;
}

const cutOffAfter =
  <A extends unknown[]>(act: (...args: A) => unknown) =>
  (...args: A): never => {
    act(...args);
    throw new Error('cut off');
  };

it('the same agent continues with the reason alone', async () => {
  const { world, id } = await redWorld();
  const before = world.step(id);
  await world.tick();

  expect(world.runs.stepSessions(id)).toHaveLength(1);
  expect(world.continued).toHaveLength(1);
  expect(world.continued[0]?.prompt).toContain(LOG);
  expect(world.continued[0]?.prompt).not.toContain('Implement it.');
  expect(world.step(id)).toMatchObject({ id: before.id, state: 'running', branch_fetch: null, finished_at: null });
  expect(world.runs.listReturns(id)).toEqual([
    {
      run_id: id,
      number: 1,
      source: 'checks',
      commit_sha: BROKEN,
      report: null,
      session_id: before.id,
      new_agent: false,
      created_at: NOW,
    },
  ]);
  expect(world.sentBack).toEqual([id]);

  await world.endRound(id, true, { commit: FIXED });
  await world.tick();
  expect(world.statesOf([id])).toEqual(['completed']);
  expect([world.launched.length, world.continued.length]).toEqual([1, 1]);
});

it('a return does not begin while nightdokk stops', async () => {
  const { world, id } = await redWorld();
  world.isStopping = true;
  await expect(world.tick()).rejects.toThrow(StoppingError);
  expect([world.continued, world.returnsOf(id), world.containers, world.errors]).toEqual([[], [], [], []]);
  expect([world.statesOf([id]), world.step(id).state]).toEqual([['running'], 'completed']);
});

it('one agent works seven rounds and then the run fails', async () => {
  const { world, id } = await redWorld();
  for (let round = 0; round < 6; round += 1) {
    await world.tick();
    expect(world.statesOf([id])).toEqual(['running']);
    await world.endRound(id, false);
  }
  await world.tick();
  expect(world.statesOf([id])).toEqual(['failed']);
  expect([world.runs.stepSessions(id).length, world.launched.length, world.continued.length]).toEqual([1, 1, 6]);
  expect(world.returnsOf(id).map(({ number }) => number)).toEqual([1, 2, 3, 4, 5, 6]);
});

function cutOff(world: MovingWorld, moment: 'start' | 'count' | 'session' | 'run'): () => void {
  const { runs, sessions, computer } = world;
  const [addReturn, updateRun] = [runs.addReturn.bind(runs), runs.updateRun.bind(runs)];
  const updateSession = sessions.updateSession.bind(sessions);
  if (moment === 'count') runs.addReturn = cutOffAfter(addReturn);
  if (moment === 'run') runs.updateRun = cutOffAfter(updateRun);
  if (moment === 'session') sessions.updateSession = cutOffAfter(updateSession);
  if (moment === 'start') {
    computer.during = (call) => {
      if (call === 'continueWork') throw new Error('cut off');
    };
  }
  return () => {
    Object.assign(runs, { addReturn, updateRun });
    Object.assign(sessions, { updateSession });
    computer.during = () => undefined;
  };
}

it.each((['start', 'count', 'session', 'run'] as const).flatMap((moment) => [true, false].map((stops) => [moment, stops] as const)))(
  'a move cut off at any point is counted once and leaves one agent: %s, %s',
  async (moment, stops) => {
    const { world, id } = await redWorld();
    world.containersStop = stops;
    const repair = cutOff(world, moment);
    await world.tick();
    repair();
    expect(world.errors).toMatchObject([{ error: { message: 'cut off' } }]);
    expect(world.containers).toHaveLength(stops ? 0 : 1);
    expect(world.returnsOf(id)).toEqual([]);
    expect([world.statesOf([id]), world.step(id).state]).toEqual([['running'], 'completed']);
    if (world.containers.length > 0) {
      await world.tick();
      expect(world.returnsOf(id)).toEqual([]);
      world.containers.length = 0;
    }
    for (let round = 0; round < 3; round += 1) await world.tick();
    expect(world.runs.stepSessions(id)).toHaveLength(1);
    expect(world.step(id).state).toBe('running');
    expect(world.returnsOf(id)).toEqual([{ number: 1, session_id: world.step(id).id }]);
    expect(world.containers).toEqual([world.step(id).id]);
  },
);

it('a run waits for a new container that was not saved and does not stop', async () => {
  const { world, id } = await redWorld();
  world.containersStop = false;
  const addReturn = world.runs.addReturn.bind(world.runs);
  world.runs.addReturn = (returned) => {
    addReturn(returned);
    throw new ExecutorFailedError('cut off');
  };
  await world.tick();
  expect(world.containers).toEqual([world.step(id).id]);
  expect([world.statesOf([id]), world.returnsOf(id)]).toEqual([['running'], []]);
});

it('a return waits for podman and then goes on', async () => {
  const { world, id } = await redWorld();
  world.computer.during = (call) => {
    if (call !== 'continueWork') return;
    world.computer.available = false;
    throw new ExecutorFailedError('Cannot connect to Podman');
  };
  await world.tick();
  expect([world.statesOf([id]), world.returnsOf(id)]).toEqual([['running'], []]);
  world.computer.during = () => undefined;
  world.computer.available = true;
  await world.tick();
  expect(world.returnsOf(id)).toHaveLength(1);
  expect(world.step(id).state).toBe('running');
});

it('a return waits while podman misses a single question', async () => {
  const { world, id } = await redWorld();
  world.computer.during = (call) => {
    if (call === 'continueWork') throw new NodeUnavailableError();
  };
  await world.tick();
  expect([world.statesOf([id]), world.returnsOf(id)]).toEqual([['running'], []]);
});

it('a return waits for what an earlier start left, also if it could be stopped', async () => {
  const { world, id } = await redWorld();
  const { id: session } = world.step(id);
  world.containers.push(session);
  await world.tick();
  expect([world.containers, world.returnsOf(id)]).toEqual([[session], []]);
  world.containers.length = 0;
  await world.tick();
  expect(world.returnsOf(id)).toHaveLength(1);
});

it('comments of people start the count of rounds again', async () => {
  const { world, id } = await startedWorld();
  const open = { state: 'open', wanted: BROKEN, has_work: true, has_conflict: false, may_fix_conflict: false } as const;
  for (let round = 1; round <= 10; round += 1) {
    world.request = { ...open, is_merging: false, has_comments: round === 5 };
    await world.endRound(id, false, { commit: BROKEN });
    await world.tick();
    world.request = { ...open, is_merging: false, has_comments: false };
  }
  expect(world.runs.listReturns(id).filter(({ source }) => source === 'comments')).toHaveLength(1);
  expect(world.runs.listReturns(id).length).toBeGreaterThan(MAX_RETURNS);
  expect(world.statesOf([id])).toEqual(['running']);
});

it('a return that cannot start fails the run with its reason', async () => {
  const { world, id } = await redWorld();
  world.computer.diskFull = true;
  await world.tick();
  const failure = { kind: 'launch_failed', step_id: 'implement', error: 'disk full' };
  expect(world.runs.getRun(id)).toMatchObject({ state: 'failed', current_step_id: 'implement', failure });
  expect(world.returnsOf(id)).toEqual([]);
  expect(world.sentBack).toEqual([]);
});

it('a new agent takes over a lost conversation once and counts no round', async () => {
  const { world, id } = await redWorld();
  await world.tick();
  const first = world.step(id);
  world.end(id, { state: 'failed', isLost: true });
  await world.tick();

  const second = world.launched[1];
  expect(world.continued).toHaveLength(1);
  expect(second?.prompt).toMatch(/^Implement it\./);
  expect(second?.prompt).toContain('its commits are on the current branch');
  expect(second?.prompt).toContain(`up to ${BROKEN}`);
  expect(second?.prompt).toContain(LOG);
  expect(second?.prompt).not.toContain('Earlier the work came back');
  expect(second?.options.source).toEqual({ kind: 'workspace_of', previous: first.id });
  expect(world.runs.stepSessions(id).map(({ state }) => state)).toEqual(['failed', 'running']);
  expect(world.returnsOf(id)).toEqual([{ number: 1, session_id: first.id }]);
  expect(world.sentBack).toEqual([id, id]);

  world.end(id, { state: 'failed', isLost: true });
  await world.tick();
  expect(world.statesOf([id])).toEqual(['failed']);
  expect(world.runs.stepSessions(id)).toHaveLength(2);
});

it('a new agent that took a return over is not replaced', async () => {
  const { world, id } = await redWorld(null);
  await world.tick();
  expect(world.returnsOf(id)).toEqual([{ number: 1, session_id: world.step(id).id }]);
  expect(world.runs.listReturns(id)[0]?.new_agent).toBe(true);
  world.end(id, { state: 'failed', isLost: true });
  await world.tick();
  expect(world.statesOf([id])).toEqual(['failed']);
  expect(world.runs.stepSessions(id)).toHaveLength(2);
});

it('a new agent also reads why the work came back before', async () => {
  const { world, id } = await redWorld();
  await world.tick();
  await world.endRound(id, false);
  await world.tick();
  world.end(id, { state: 'failed', isLost: true });
  await world.tick();
  expect(world.launched[1]?.prompt.split('- the automatic checks of commit')).toHaveLength(2);
  expect(world.returnsOf(id)).toHaveLength(2);
});

it('a cancelled run sends nothing back', async () => {
  const { world, id } = await redWorld();
  await world.cancel(id);
  await world.tick();
  expect([world.launched.length, world.continued.length]).toEqual([1, 0]);
  expect(world.returnsOf(id)).toEqual([]);
});

it('a return is saved only with its session', async () => {
  const { world, id } = await redWorld();
  world.runs.addReturn = () => {
    throw new Error('disk I/O error');
  };
  await world.tick();
  expect(world.step(id).state).toBe('completed');
  expect(world.returnsOf(id)).toEqual([]);
});

it.each(['run', 'return before', 'return after', 'container'] as const)(
  'a return that is cut off is counted once and starts one agent: %s',
  async (moment) => {
    const { world, id } = await redWorld(null);
    const { runs } = world;
    const [addReturn, updateRun] = [runs.addReturn.bind(runs), runs.updateRun.bind(runs)];
    if (moment === 'run') runs.updateRun = cutOffAfter(updateRun);
    if (moment === 'return after') runs.addReturn = cutOffAfter(addReturn);
    if (moment === 'return before') runs.addReturn = cutOffAfter(() => undefined);
    world.computer.during = (call) => {
      if (moment === 'container' && call === 'start') throw new Error('cut off');
    };
    await world.tick();
    Object.assign(runs, { addReturn, updateRun });
    world.computer.during = () => undefined;
    for (let round = 0; round < 3; round += 1) await world.tick();

    expect(world.runs.stepSessions(id)).toHaveLength(2);
    expect(world.runs.listReturns(id)).toMatchObject([
      { run_id: id, number: 1, source: 'checks', commit_sha: BROKEN, report: null, session_id: world.step(id).id },
    ]);
    expect(world.launched).toHaveLength(moment === 'container' ? 1 : 2);
  },
);

it('refused commits come back with their report, and a new agent learns when they were accepted', async () => {
  const { world, id } = await startedWorld();
  const accepted = world.fetched;
  world.fetched = () => ({ kind: 'forbidden_mention', at: NOW, report: 'a name in notes.txt' });
  world.end(id);
  await world.tick();
  expect(world.continued[0]?.prompt).toContain('a name in notes.txt');
  expect(world.continued[0]?.prompt).toContain('Rewrite your own commits');
  expect(world.runs.listReturns(id)).toMatchObject([{ source: 'forbidden_mention', report: 'a name in notes.txt', commit_sha: null }]);

  world.fetched = accepted;
  world.end(id, { commit: FIXED, state: 'failed', isLost: true });
  await world.tick();
  const prompt = world.launched[1]?.prompt;
  expect(prompt).toContain('were accepted since then');
  expect(prompt).toContain('- the commits had a secret');
  expect(prompt).not.toContain('a name in notes.txt');
  expect(prompt).not.toContain('Rewrite your own commits');
  expect(world.returnsOf(id)).toHaveLength(1);
  expect(world.sentBack).toEqual([id]);
});

it('a new agent in place of a lost one also learns of commits that were refused since', async () => {
  const { world, id } = await redWorld();
  await world.tick();
  world.fetched = () => ({ kind: 'forbidden_mention', at: NOW, report: 'a name in notes.txt' });
  world.end(id, { state: 'failed', isLost: true });
  await world.tick();
  expect(world.launched[1]?.prompt).toContain(LOG);
  expect(world.launched[1]?.prompt).toContain('a name in notes.txt');
  expect(world.returnsOf(id)).toHaveLength(1);
});

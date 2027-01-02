import { expect, it } from 'vitest';
import { ExecutorFailedError, NodeUnavailableError, StoppingError, UnknownProviderError, UnsavedFailedStartError } from '../core/errors.ts';
import { inNewContext } from '../core/lock.ts';
import { create } from '../core/model.ts';
import { QueueHold } from '../core/starts.ts';
import { later } from '../core/time.ts';
import { sql } from '../database/sql.ts';
import { fullWorld, MINUTE, OTHER, repeated, RunWorld, SECOND_NODE, WORK } from '../test/runWorld.ts';
import { ID, idOf, NOW } from '../test/samples.ts';
import { aRun, aStep } from '../test/storedRuns.ts';

const HOUR = 60 * MINUTE;

it('runs over the limit wait queued and start in the order they were created', async () => {
  const { world, working } = await fullWorld();
  const waiting = await world.startMany(2);
  expect(world.statesOf(working)).toEqual(repeated('running', 3));
  expect(world.statesOf(waiting)).toEqual(['queued', 'queued']);
  expect(world.runs.stepSessions(waiting[0] ?? '')).toEqual([]);
  expect(world.launched).toHaveLength(3);

  await world.tick();
  expect(world.launched).toHaveLength(3);

  world.finish(working[1] ?? '');
  await world.tick();
  expect(world.statesOf([working[1] ?? '', ...waiting])).toEqual(['completed', 'running', 'queued']);
  expect(world.launched).toHaveLength(4);

  await world.tick();
  expect(world.statesOf(waiting)).toEqual(['running', 'queued']);
});

it('a run that waits for the user gives its place to the queue', async () => {
  const { world, working } = await fullWorld();
  const waiting = await world.start();
  const [first = ''] = working;
  world.changeStep(first, { state: 'completed' });
  await world.queue.tick(ID, () => {
    world.states.change(world.runs.getRun(first), { state: 'waiting_input', step_id: 'implement' });
    return Promise.resolve();
  });
  expect(world.statesOf([first, waiting])).toEqual(['waiting_input', 'running']);
});

it('a run that waits for its checks gives its place to the queue', async () => {
  const { world, working } = await fullWorld();
  const waiting = await world.start();
  world.finish(working[0] ?? '');
  await world.queue.tick(ID, () => Promise.resolve());
  expect(world.step(working[0] ?? '').state).toBe('completed');
  expect(world.statesOf([working[0] ?? '', waiting])).toEqual(['running', 'running']);
});

it('runs that wait for an answer of their agent do not stall a fourth', async () => {
  const { world, working } = await fullWorld();
  for (const id of working) world.changeStep(id, { state: 'waiting_input' });
  const fourth = await world.start();
  expect(world.statesOf([...working, fourth])).toEqual(repeated('running', 4));
});

it('a queued run that fails to launch does not block the next one', async () => {
  const { world, working } = await fullWorld();
  const waiting = await world.startMany(2);
  world.finish(working[0] ?? '');
  world.failNextStart = new ExecutorFailedError('no such mount');
  await world.tick();
  expect(world.statesOf(waiting)).toEqual(['failed', 'running']);
  expect(world.runs.getRun(waiting[0] ?? '').failure).toEqual({ kind: 'launch_failed', step_id: 'implement', error: 'no such mount' });
});

it('a queued run that already has its step is counted once and not launched again', async () => {
  const { world, working } = await fullWorld();
  const [interrupted = '', behind = ''] = await world.startMany(2);
  world.finish(working[0] ?? '');
  await world.tick();
  expect(world.statesOf([interrupted])).toEqual(['running']);
  world.runs.updateRun({ ...world.runs.getRun(interrupted), state: 'queued' });

  await world.tick();

  expect(world.statesOf([interrupted, behind])).toEqual(['running', 'queued']);
  expect(world.runs.stepSessions(interrupted)).toHaveLength(1);
  expect(world.launched).toHaveLength(4);
});

it('a queued run that cannot be started fails with its reason and the line goes on', async () => {
  const { world, working } = await fullWorld();
  const broken = await world.start({ ...WORK, needs_approval: true });
  const healthy = await world.start();
  const { snapshot_id } = world.runs.getRun(broken);
  world.stored.database.run(sql`UPDATE config_snapshots SET payload_json = '{}' WHERE id = ${snapshot_id}`);
  world.finish(working[0] ?? '');
  await world.tick();
  await world.tick();
  expect(world.runs.getRun(broken)).toMatchObject({
    state: 'failed',
    failure: {
      kind: 'launch_failed',
      step_id: 'implement',
      error: "The run's stored profile could not be read: sha256 does not match payload_json digest",
    },
  });
  expect(world.statesOf([healthy])).toEqual(['running']);
});

it('a run resumed from a usage limit above the limit holds the queue until the count drops', async () => {
  const { world, working } = await fullWorld();
  const [first = '', second = '', third = ''] = working;
  world.pause(first, later(NOW, 25 * MINUTE), {});
  await world.tick(20 * MINUTE);
  expect(world.statesOf([first])).toEqual(['paused_limit']);
  const replacement = await world.start();
  await world.tick();
  expect(world.statesOf([replacement])).toEqual(['running']);

  world.goOn(first);
  await world.tick();
  const waiting = await world.start();
  world.finish(second);
  await world.tick();
  expect(world.statesOf([first, waiting])).toEqual(['running', 'queued']);

  world.finish(third);
  await world.tick();
  expect(world.statesOf([waiting])).toEqual(['running']);
});

it.each([1, 2, 3, 4, 5, 6])('no queued run overtakes an older one when podman misses one check: %i', async (unanswered) => {
  const { world, working } = await fullWorld();
  const [older = '', newer = ''] = await world.startMany(2);
  world.finish(...working.slice(0, 2));
  let checks = 0;
  world.computer.during = (call) => {
    if (call === 'isAvailable') world.computer.available = ++checks !== unanswered;
  };
  await world.tick();
  if (world.statesOf([newer])[0] === 'running') expect(world.statesOf([older])).toEqual(['running']);
  world.computer.during = () => undefined;
  world.computer.available = true;
  await world.tick();
  expect(world.statesOf([older, newer])).toEqual(['running', 'running']);
});

it('a step with an unknown provider fails the run with the error', async () => {
  const world = new RunWorld();
  await expect(world.start(OTHER)).rejects.toThrow(new UnknownProviderError('claude'));
  const [run] = world.runs.listRunningRuns();
  expect(run).toBeUndefined();
  const [{ id } = { id: '' }] = world.stored.database.all(sql`SELECT id FROM orchestrator_runs`);
  const failure = { kind: 'launch_failed', step_id: 'implement', error: "No provider is configured as 'claude'" };
  expect(world.runs.getRun(String(id))).toMatchObject({ state: 'failed', failure });
  expect(world.runs.stepSessions(String(id))).toEqual([]);
});

it('a full disk leaves a new run in the queue and stores no step', async () => {
  const world = new RunWorld();
  world.computer.diskFull = true;
  const id = await world.start();
  expect(world.runs.getRun(id)).toMatchObject({ state: 'queued', failure: null });
  expect(world.runs.stepSessions(id)).toEqual([]);
});

it('a container that does not start fails both the step and the run', async () => {
  const world = new RunWorld();
  world.failNextStart = new ExecutorFailedError('podman refused the container');
  const key = idOf(50);
  const wanted = { node_id: ID, project_id: ID, key, tags: [] };
  await expect(world.queue.start(WORK, wanted)).rejects.toThrow('podman refused');
  expect(world.runs.stepSessions(key)).toHaveLength(1);
  expect(world.step(key)).toMatchObject({ state: 'failed', error_message: 'podman refused the container' });
  const failure = { kind: 'launch_failed', step_id: 'implement', error: 'podman refused the container' };
  expect(world.runs.getRun(key)).toMatchObject({ state: 'failed', failure });
});

it('a run stays queued when podman stops answering right before its start', async () => {
  const { world, working } = await fullWorld();
  const waiting = [await world.start(OTHER), await world.start()];
  world.useUp('claude', later(NOW, HOUR));
  world.finish(working[0] ?? '');
  world.computer.during = (call) => {
    if (call === 'hasImage') world.computer.available = false;
  };
  await world.tick();
  expect(world.statesOf(waiting)).toEqual(['queued', 'queued']);
  expect(world.shownHolds()).toEqual([]);
  world.computer.during = () => undefined;
  world.computer.available = true;
  await world.tick();
  expect(world.statesOf(waiting)).toEqual(['queued', 'running']);
});

it('a place that is taken while the queue waits for an answer is not given away twice', async () => {
  const { world, working } = await fullWorld();
  const [asking = ''] = working;
  world.changeStep(asking, { state: 'waiting_input' });
  const key = idOf(50);
  world.computer.during = (call) => {
    if (call === 'hasImage' && world.step(asking).state === 'waiting_input') world.changeStep(asking, { state: 'running' });
  };
  const run = await world.queue.start(WORK, { node_id: ID, project_id: ID, key, tags: [] });
  expect(run.state).toBe('queued');

  world.changeStep(asking, { state: 'waiting_input' });
  await world.tick();
  expect(world.statesOf([key])).toEqual(['queued']);
  expect(world.shownHolds()).toEqual([]);

  world.finish(working[1] ?? '');
  await world.tick();
  expect(world.statesOf([key])).toEqual(['running']);
});

it('a run that goes on after a limit while the queue waits for an answer keeps its place', async () => {
  const { world, working } = await fullWorld();
  const [paused = '', finished = ''] = working;
  world.pause(paused, later(NOW, 25 * MINUTE), { overloads: 1 });
  await world.tick();
  const [next] = await world.startMany(1);
  const key = next ?? '';
  expect(world.statesOf([paused, key])).toEqual(['paused_limit', 'queued']);
  world.computer.during = (call) => {
    if (call === 'hasImage' && world.step(paused).state === 'paused_limit') world.goOn(paused);
  };
  await world.tick();
  expect(world.step(paused).state).toBe('running');
  expect(world.statesOf([paused, key])).toEqual(['paused_limit', 'queued']);

  world.finish(finished);
  await world.tick();
  expect(world.statesOf([paused, key])).toEqual(['running', 'running']);
});

it('a run whose project is still being fetched waits alone and says why', async () => {
  const world = new RunWorld();
  const fetching = create(QueueHold, { kind: 'github', message: 'Fetching the project' });
  const keys = [idOf(50), idOf(51)];
  let isFetched = false;
  world.folderOf = ({ id }) => Promise.resolve(id === keys[0] && !isFetched ? fetching : 'copy');
  for (const key of keys) await world.queue.start(WORK, { node_id: ID, project_id: ID, key, tags: [] });
  await world.tick();
  expect(world.statesOf(keys)).toEqual(['queued', 'running']);
  expect(world.queue.heldRuns(ID)).toEqual(new Map([[keys[0], fetching]]));
  isFetched = true;
  await world.tick();
  expect(world.step(keys[0] ?? '').source_ref).toBe(`nightdokk/${keys[0] ?? ''}`);
  expect(world.launched.at(-1)?.options).toEqual({ source: { kind: 'project', folder: 'copy' } });
});

it('the first session gets what the profile and the project say', async () => {
  const world = new RunWorld();
  const id = await world.start();
  const [launched] = world.launched;
  expect(launched).toMatchObject({ prompt: 'Implement it.', options: { source: { kind: 'project', folder: 'owner' } } });
  expect(launched?.session).toMatchObject({
    node_id: ID,
    project_id: ID,
    snapshot_id: world.runs.getRun(id).snapshot_id,
    orchestrator: { run_id: id, step_id: 'implement' },
    title: 'build',
    provider: 'codex',
    agent: 'coder',
    mode: 'autonomous',
    state: 'queued',
    source_ref: '/projects/demo',
    branch_name: `nightdokk/${id}`,
    needs_graphics: false,
  });
});

it('a run with a chosen source starts from it', async () => {
  const world = new RunWorld();
  const snapshot_id = world.runs.getRun(await world.start()).snapshot_id;
  world.runs.createRun(aRun(50, { snapshot_id, current_step_id: null, source_ref: 'develop' }));
  await world.tick();
  expect(world.launched.at(-1)?.options).toEqual({ source: { kind: 'source_ref' } });
  expect(world.step(idOf(50))).toMatchObject({ source_ref: 'develop', orchestrator: { step_id: 'implement' } });
});

it('each computer has its own places, queue and reasons', async () => {
  const { world } = await fullWorld();
  world.addSecondNode();
  const here = await world.start();
  const there = await world.start(WORK, SECOND_NODE);
  expect(world.statesOf([here, there])).toEqual(['queued', 'running']);
  world.computer.diskFull = true;
  const waiting = await world.start(WORK, SECOND_NODE);
  await world.queue.tick(SECOND_NODE, () => Promise.resolve());
  expect([...world.queue.heldRuns(SECOND_NODE).keys()]).toEqual([waiting]);
  expect(world.queue.queueHolds(ID)).toEqual([]);
});

it('nothing starts while Nightdokk stops and the run stays queued', async () => {
  const world = new RunWorld();
  world.computer.diskFull = true;
  const waiting = await world.start();
  world.computer.diskFull = false;
  world.isStopping = true;
  await expect(world.tick()).rejects.toThrow(StoppingError);
  await expect(world.start()).rejects.toThrow(StoppingError);
  expect(world.statesOf([waiting])).toEqual(['queued']);
  expect(world.runs.listQueuedRuns()).toHaveLength(1);
});

it('a run is not stored while podman does not answer', async () => {
  const world = new RunWorld();
  world.computer.available = false;
  await expect(world.start()).rejects.toThrow(NodeUnavailableError);
  expect(world.runs.listQueuedRuns()).toEqual([]);
});

it('an unexpected error fails no run', async () => {
  const world = new RunWorld();
  world.computer.diskFull = true;
  const waiting = await world.start();
  world.computer.diskFull = false;
  world.folderOf = () => Promise.reject(new TypeError('a mistake in the code'));
  await expect(world.tick()).rejects.toThrow('a mistake in the code');
  expect(world.statesOf([waiting])).toEqual(['queued']);
});

it.each(['start', 'tick'] as const)('a run waits for a session that is not saved as failed: %s', async (way) => {
  const world = new RunWorld();
  const key = idOf(50);
  const enter = () => world.queue.start(WORK, { node_id: ID, project_id: ID, key, tags: [] });
  if (way === 'tick') {
    world.computer.diskFull = true;
    await enter();
    world.computer.diskFull = false;
  }
  world.failNextStart = new UnsavedFailedStartError('no such image');
  await expect(way === 'start' ? enter() : world.tick()).rejects.toThrow('no such image');
  expect(world.runs.getRun(key)).toMatchObject({ state: 'running', failure: null });
  expect(world.step(key).state).toBe('provisioning');
});

it('a run that got its session in another way is not launched again', async () => {
  const world = new RunWorld();
  world.computer.diskFull = true;
  const waiting = await world.start();
  world.computer.diskFull = false;
  world.computer.during = (call) => {
    if (call !== 'hasImage') return;
    const fields = { orchestrator: { run_id: waiting, step_id: 'implement' }, branch_name: `nightdokk/${waiting}` };
    world.sessions.createSession(aStep(60, 50, fields));
  };
  await world.tick();
  expect(world.launched).toEqual([]);
  expect(world.runs.stepSessions(waiting)).toHaveLength(1);
});

it.each(['start', 'tick'] as const)('a cancel during a start that fails waits for it and wins: %s', async (way) => {
  const world = new RunWorld();
  const key = idOf(50);
  const enter = () => world.queue.start(WORK, { node_id: ID, project_id: ID, key, tags: [] });
  if (way === 'tick') {
    world.computer.diskFull = true;
    await enter();
    world.computer.diskFull = false;
  }
  const cancels: Promise<void>[] = [];
  world.computer.during = (call) => {
    if (call === 'start') cancels.push(inNewContext(() => world.cancel(key)));
    return new Promise((resolve) => setImmediate(resolve));
  };
  world.failNextStart = new ExecutorFailedError('no such mount');
  await (way === 'start' ? enter().catch(() => undefined) : world.tick());
  await Promise.all(cancels);
  expect(cancels).toHaveLength(1);
  expect(world.runs.getRun(key)).toMatchObject({ state: 'cancelled', failure: { kind: 'launch_failed' } });
});

import { expect, it } from 'vitest';
import { UnsavedFailedStartError } from '../core/errors.ts';
import { create } from '../core/model.ts';
import type { PullRequestFacts } from '../core/pullRequests.ts';
import type { OrchestratorRun } from '../core/run.ts';
import { RunProfile } from '../core/runProfile.ts';
import { buildRuns } from '../core/runs.ts';
import type { Session } from '../core/session.ts';
import type { SessionState } from '../core/stateMachine.ts';
import { SqliteRunRepository } from '../database/runs.ts';
import { sql } from '../database/sql.ts';
import { noPullRequests } from '../features/pull-requests/pullRequests.ts';
import { JoinedWorld } from '../test/joinedWorld.ts';
import { WORK } from '../test/runWorld.ts';
import { idOf } from '../test/samples.ts';

const GATED = create(RunProfile, { ...WORK, needs_approval: true });
const HOUR = 3600;

function diskFull(): never {
  throw new Error('disk full');
}

async function failedRun(): Promise<{ world: JoinedWorld; id: string; failed: OrchestratorRun }> {
  const { world, id } = await JoinedWorld.withRun();
  await world.loseTheContainer(id);
  await world.tick();
  const failed = world.run(id);
  expect(failed).toMatchObject({ state: 'failed', failure: { kind: 'step_failed' } });
  return { world, id, failed };
}

function refuseToSave(world: JoinedWorld, ...states: readonly SessionState[]): () => void {
  const { sessions } = world.records;
  const updateSession = sessions.updateSession.bind(sessions);
  sessions.updateSession = (session) => {
    if (states.includes(session.state)) throw new Error('database is locked');
    updateSession(session);
  };
  return () => void (sessions.updateSession = updateSession);
}

const judge = (world: JoinedWorld, passed: boolean): void => void world.database.run(sql`UPDATE run_commits SET checks_passed = ${passed}`);

const isArchived = ({ archiving, archived_at }: Session): boolean => archiving || archived_at !== null;
const archivedSteps = (world: JoinedWorld, id: string): boolean[] => world.steps(id).map(isArchived);

async function tickThreeTimes(world: JoinedWorld): Promise<void> {
  for (let round = 0; round < 3; round += 1) {
    await world.carryOutActions();
    await world.tick();
  }
}

it('a failed run stays open until you cancel it and keeps its reason', async () => {
  const { world, id, failed } = await failedRun();
  await tickThreeTimes(world);
  expect(world.run(id)).toEqual(failed);
  expect(world.step(id)).toMatchObject({ archiving: false, archived_at: null });

  const cancelled = await world.cancel(id);
  expect(cancelled).toMatchObject({ state: 'cancelled', failure: failed.failure });
  expect(world.run(id)).toEqual(cancelled);
  expect(world.step(id).archiving).toBe(true);
  await world.carryOutActions();
  const archived = world.step(id);
  expect(archived).toMatchObject({ state: 'failed', archived_at: world.clock.now() });

  world.clock.pass(HOUR);
  expect(await world.cancel(id)).toEqual(cancelled);
  await world.carryOutActions();
  await world.tick();
  expect(world.run(id)).toEqual(cancelled);
  expect(world.step(id)).toEqual(archived);
});

it.each(['the archive', 'the run'] as const)('a cancel that cannot save %s leaves the run failed and its session open', async (refused) => {
  const { world, id, failed } = await failedRun();
  const { actions, runs } = world.records;
  const [saveClosing, updateRun] = [actions.saveClosing.bind(actions), runs.updateRun.bind(runs)];
  if (refused === 'the archive') actions.saveClosing = diskFull;
  else runs.updateRun = diskFull;
  await expect(world.cancel(id)).rejects.toThrow('disk full');
  Object.assign(actions, { saveClosing });
  Object.assign(runs, { updateRun });

  expect(world.run(id)).toEqual(failed);
  expect(world.step(id).archiving).toBe(false);
  expect((await world.cancel(id)).state).toBe('cancelled');
  expect(world.step(id).archiving).toBe(true);
});

it('after a restart the sessions of a cancelled run are still archived', async () => {
  const { world, id } = await failedRun();
  await world.cancel(id);
  await world.restart();
  expect(world.step(id)).toMatchObject({ archiving: true, archived_at: null });
  world.sessions.waitingActions.carryOutWaiting();
  await world.carryOutActions();
  expect(world.step(id).archived_at).not.toBeNull();
});

it('a working run that you cancel stops its agent, keeps its commits and stays cancelled', async () => {
  const { world, id } = await JoinedWorld.withRun();
  const container = world.containerOf(id);
  world.executor.commit(container, 'half done');
  const cancelled = await world.cancel(id);
  expect(cancelled).toMatchObject({ state: 'cancelled', failure: null });
  await world.carryOutActions();
  expect(() => world.executor.containers.running(container)).toThrow('does not run');
  await world.sessions.fetches.fetchAll(cancelled.node_id);
  await world.tick();

  expect(world.run(id)).toEqual(cancelled);
  expect(world.steps(id)).toMatchObject([{ state: 'cancelled', branch_fetch: { kind: 'fetched' } }]);
  expect(world.step(id).archived_at).not.toBeNull();
});

it.each(['waiting_input', 'paused_limit'] as const)(
  'a cancelled run that waited is being stopped until its session is archived: %s',
  async (state) => {
    const { world, id } = await JoinedWorld.withRun();
    world.changeStep(id, { state, paused_limit: state === 'paused_limit' ? { resume_at: world.clock.now() } : null });
    await world.cancel(id);
    expect(world.shown(id)).toMatchObject({ state: 'cancelled', reason: { kind: 'cancelling' } });
    await world.carryOutActions();
    expect(world.shown(id)).toMatchObject({ state: 'cancelled', reason: null });
    await world.carryOutActions();
    expect(world.shown(id).reason).toBeNull();
  },
);

it.each([true, false])('a cancelled run that waited for its connection never continues, also if it holds: %s', async (holds) => {
  const { world, id } = await JoinedWorld.withRun();
  const { connections } = world.sessions;
  world.connection.isDown = true;
  await connections.checkNow('codex');
  await world.says(id, 'id', 'lost');
  await world.tick();
  expect(world.shown(id)).toMatchObject({ state: 'paused_limit', reason: { kind: 'no_connection' } });

  const cancelled = await world.cancel(id);
  world.clock.pass(HOUR);
  world.connection.isDown = !holds;
  for (let passed = 0; passed <= 60; passed += 10) {
    world.clock.pass(10);
    await connections.checkNow('codex');
  }
  expect(connections.holds('codex')).toBe(holds);
  await world.scheduler.tick();
  await world.carryOutActions();
  await world.scheduler.tick();
  await world.tick();

  expect(world.shown(id)).toMatchObject({ state: 'cancelled', reason: null });
  await world.carryOutActions();
  expect(world.shown(id).reason).toBeNull();
  expect(world.run(id)).toEqual(cancelled);
  expect(world.step(id).archived_at).not.toBeNull();
  expect(world.executor.requests.takeSent().filter((sent) => 'create' in sent)).toHaveLength(1);
});

it('the steps of a run are archived only when the run is done', async () => {
  const { world, id } = await JoinedWorld.withRun({ profile: GATED, isChecked: true });
  world.executor.commit(world.containerOf(id), 'first work');
  await world.says(id, 'done');
  await world.tick();
  judge(world, false);
  await world.tick();
  expect(archivedSteps(world, id)).toEqual([false, false]);

  world.executor.commit(world.containerOf(id), 'second work');
  await world.says(id, 'done');
  await world.tick();
  judge(world, true);
  await world.tick();
  expect(world.run(id).state).toBe('waiting_input');
  expect(archivedSteps(world, id)).toEqual([false, false]);

  await world.runs.actions.approve(id, world.step(id).id);
  expect(world.run(id).state).toBe('completed');
  expect(archivedSteps(world, id)).toEqual([true, true]);
  await world.carryOutActions();
  expect(world.steps(id).map(({ state, archived_at }) => [state, archived_at !== null])).toEqual([
    ['completed', true],
    ['completed', true],
  ]);
});

it.each(['cancelled', 'failed'] as const)('a cancelled run archives its steps and a failed one does not: %s', async (state) => {
  const { world, id } = await JoinedWorld.withRun();
  if (state === 'cancelled') await world.cancelStep(id);
  else await world.loseTheContainer(id);
  await tickThreeTimes(world);
  expect(world.run(id).state).toBe(state);
  expect(archivedSteps(world, id)).toEqual([state === 'cancelled']);
});

it('a run does not end while the archive of a step cannot be saved', async () => {
  const { world, id } = await JoinedWorld.withRun();
  await world.cancelStep(id);
  const { actions } = world.records;
  const saveClosing = actions.saveClosing.bind(actions);
  actions.saveClosing = diskFull;
  await world.tick();
  actions.saveClosing = saveClosing;
  expect(world.run(id).state).toBe('running');
  expect(archivedSteps(world, id)).toEqual([false]);

  await world.tick();
  expect(world.run(id).state).toBe('cancelled');
  expect(archivedSteps(world, id)).toEqual([true]);
});

it('Podman going down pauses the runs and holds the queue', async () => {
  const world = await JoinedWorld.open();
  const [id] = [await world.start(), await world.start(), await world.start()];
  const waiting = await world.start();
  const { requests, containers } = world.executor;
  const { sessions } = world.records;
  const updateSession = sessions.updateSession.bind(sessions);
  sessions.updateSession = (session) => {
    updateSession(session);
    requests.isGone = session.provider_session_id !== null;
  };
  containers.says(world.containerOf(id), ['id']);
  await expect(world.sessions.output.read(world.step(id).id, world.containerOf(id))).rejects.toThrow('Cannot connect to Podman');
  sessions.updateSession = updateSession;
  await world.sessions.holds.holdForProblem(world.step(id), new Error('connection lost'));
  await world.look();
  await world.tick();
  expect([world.run(id).state, world.run(waiting).state]).toEqual(['running', 'queued']);
  expect(buildRuns(new SqliteRunRepository(world.database).getRunRecords(id))).toMatchObject([{ reason: { kind: 'node_unavailable' } }]);

  requests.isGone = false;
  await world.look();
  await world.sessions.stops.carryOut(world.step(id).id);
  await world.tick();
  expect([world.run(id).state, world.run(waiting).state]).toEqual(['paused_limit', 'running']);
});

it('a run says that its step is being cancelled until it is', async () => {
  const { world, id } = await JoinedWorld.withRun();
  expect(world.shown(id).reason).toBeNull();
  world.sessions.service.cancel(world.step(id).id);
  await world.tick();
  expect(world.shown(id)).toMatchObject({ state: 'running', reason: { kind: 'cancelling' } });
  await world.carryOutActions();
  await world.tick();
  expect(world.shown(id)).toMatchObject({ state: 'cancelled', reason: null });
  await world.carryOutActions();
  expect(world.shown(id).reason).toBeNull();
});

it.each([true, false])('a run waits for a step that is not saved as failed, also when its first step was lost: %s', async (isLost) => {
  const { world, id: other } = await JoinedWorld.withRun();
  const { runs } = world.records;
  if (isLost) runs.createRun({ ...world.run(other), id: idOf(50) });
  const saveAgain = refuseToSave(world, 'failed');
  world.executor.requests.nextGets('create', 'refused');
  if (isLost) await world.tick();
  else await expect(world.start()).rejects.toThrow(UnsavedFailedStartError);
  await world.tick();
  const id = runs.listRunningRuns().find((run) => run.id !== other)?.id ?? '';
  expect(world.steps(id)).toMatchObject([{ state: 'provisioning' }]);

  saveAgain();
  await world.scheduler.tick();
  await world.tick();
  expect([world.step(id).state, world.run(id).state]).toEqual(['failed', 'failed']);
});

it('a step that the database does not save as running fails its run and leaves no agent', async () => {
  const world = await JoinedWorld.open();
  const saveAgain = refuseToSave(world, 'running');
  await expect(world.start()).rejects.toThrow('database is locked');
  saveAgain();
  const row = world.database.get(sql`SELECT id FROM orchestrator_runs`);
  const id = String(row?.['id']);
  expect(world.steps(id).map(({ state }) => state)).toEqual(['failed']);
  const containers = await world.executor.of().containers.list();
  expect(containers.filter(({ running }) => running)).toEqual([]);
  await world.tick();
  expect(world.run(id).state).toBe('failed');
});

it('a run that goes back is running as soon as its return is saved', async () => {
  const request: PullRequestFacts = {
    state: 'open',
    wanted: null,
    has_work: true,
    has_conflict: false,
    may_fix_conflict: true,
    has_comments: false,
    is_merging: false,
  };
  let shown = request;
  const pullRequests = {
    ...noPullRequests,
    facts: () => Promise.resolve(shown),
    add: (_: string, wanted: string) => void (shown = { ...shown, wanted }),
  };
  const { world, id } = await JoinedWorld.withRun({ pullRequests });
  world.executor.commit(world.containerOf(id), 'first work');
  await world.says(id, 'id', 'done');
  await world.tick();
  judge(world, true);
  await world.tick();
  expect(world.run(id).state).toBe('waiting_input');

  const { service } = world.sessions;
  const continueWork = service.continueWork.bind(service);
  service.continueWork = async (...asked) => {
    await continueWork(...asked);
    throw new Error('cut off');
  };
  judge(world, false);
  await world.tick();
  expect(world.log.error).toHaveBeenCalledWith(expect.stringContaining(id), expect.objectContaining({ message: 'cut off' }));
  expect([world.run(id).state, world.step(id).state]).toEqual(['running', 'running']);
  expect(world.records.runs.listReturns(id)).toHaveLength(1);
});

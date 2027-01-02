import { expect, it } from 'vitest';
import { ExpectedError, StoppingError, UnsavedFailedStartError } from '../core/errors.ts';
import { sha256Of } from '../core/project.ts';
import type { PullRequestFacts } from '../core/pullRequests.ts';
import type { OrchestratorRun } from '../core/run.ts';
import { create } from '../core/model.ts';
import { RunProfile } from '../core/runProfile.ts';
import { changeSession } from '../core/session.ts';
import { QueueHold } from '../core/starts.ts';
import { later } from '../core/time.ts';
import { sql } from '../database/sql.ts';
import { BASE, LOG, MovingWorld, startedWorld } from '../test/movingWorld.ts';
import { MINUTE, OTHER, repeated, SECOND_NODE, WORK } from '../test/runWorld.ts';
import { ID, idOf, NOW } from '../test/samples.ts';
import { aRun } from '../test/storedRuns.ts';

const GATED = create(RunProfile, { ...WORK, needs_approval: true });
const BROKEN = 'b'.repeat(40);
const FIXED = 'f'.repeat(40);
const REQUEST: PullRequestFacts = {
  state: 'open',
  wanted: null,
  has_work: true,
  has_conflict: false,
  may_fix_conflict: false,
  has_comments: false,
  is_merging: false,
};
const SIGNED_OUT = create(QueueHold, { kind: 'signed_out', provider: 'codex', message: 'Signed out of codex' });

async function redWorld(): Promise<{ world: MovingWorld; id: string }> {
  const found = await startedWorld();
  await found.world.endRound(found.id, false, { commit: BROKEN, conversation: null });
  return found;
}

it('the next agent gets the clone only after the previous fetch is recorded', async () => {
  const { world, id } = await redWorld();
  const first = world.step(id);
  const recorded: unknown[] = [];
  world.computer.during = (call) => {
    if (call === 'start') recorded.push(world.sessions.getSession(first.id).branch_fetch);
  };
  await world.tick();
  expect(recorded).toEqual([{ kind: 'fetched', at: NOW, head: BROKEN }]);
  expect(world.sessions.getSession(first.id).branch_fetch).toEqual(recorded[0]);
  expect(world.launched.at(-1)?.session.id).not.toBe(first.id);
});

it('a run waiting for a usage limit is left as it is on every tick', async () => {
  const { world, id } = await startedWorld();
  world.pause(id, later(NOW, MINUTE), { limit_reset: later(NOW, MINUTE) });
  await world.tick();
  const paused = world.runs.getRun(id);
  await world.tick(1000);
  expect(paused.state).toBe('paused_limit');
  expect(world.runs.getRun(id)).toEqual(paused);
  expect(world.step(id).state).toBe('paused_limit');
  world.goOn(id);
  await world.tick();
  expect(world.statesOf([id])).toEqual(['running']);
});

it('a run moves on after podman was down when its agent finished', async () => {
  const { world, id } = await startedWorld();
  world.isChecked = false;
  world.end(id);
  world.computer.available = false;
  await world.tick();
  expect(world.statesOf([id])).toEqual(['running']);
  world.computer.available = true;
  await world.tick();
  expect(world.statesOf([id])).toEqual(['completed']);
});

it('work that comes back waits while podman is away', async () => {
  const { world, id } = await redWorld();
  world.computer.available = false;
  await world.tick();
  await world.tick();
  expect(world.statesOf([id])).toEqual(['running']);
  expect(world.runs.stepSessions(id)).toHaveLength(1);
  world.computer.available = true;
  await world.tick();
  expect(world.statesOf([id])).toEqual(['running']);
  expect(world.launched).toHaveLength(2);
});

it('a step cancelled while its container starts cancels the run', async () => {
  const { world, id } = await redWorld();
  world.computer.during = (call) => {
    if (call === 'start') world.changeStep(id, { state: 'cancelled' });
  };
  await world.tick();
  await world.tick();
  expect(world.statesOf([id])).toEqual(['cancelled']);
  expect(world.containers).toEqual([]);
});

it('a new commit of a failed agent sends the run back to work', async () => {
  const { world, id } = await redWorld();
  await world.tick();
  world.stored.database.run(sql`UPDATE run_commits SET checks_passed = 1, reviewed = 1`);
  expect(world.stageOf(id)).toBe('work');
  world.end(id, { commit: FIXED, state: 'failed' });
  await world.tick();
  expect(world.stageOf(id)).toBe('work');
  expect(world.runs.getRun(id)).toMatchObject({ state: 'failed', current_step_id: null, failure: { kind: 'step_failed' } });
  expect(world.runs.runFacts(id).head).toBe(FIXED);
});

it('run fails when the commits cannot be fetched', async () => {
  const { world, id } = await startedWorld();
  world.fetched = () => ({ kind: 'failed', at: NOW, error: 'off the run branch' });
  world.end(id);
  await world.tick();
  expect(world.runs.getRun(id)).toMatchObject({
    state: 'failed',
    current_step_id: 'implement',
    failure: { kind: 'branch_fetch_failed', step_id: 'implement', error: 'off the run branch' },
  });
  expect(world.launched).toHaveLength(1);
});

it('a run waits for the checks of its handed over commit', async () => {
  const { world, id } = await startedWorld();
  world.end(id, { commit: FIXED });
  await world.tick();
  await world.tick();
  expect(world.statesOf([id])).toEqual(['running']);
  expect(world.stageOf(id)).toBe('checks');
  expect(world.launched).toHaveLength(1);
});

it('a red verdict starts the next work step with the log and new facts start empty', async () => {
  const { world, id } = await redWorld();
  const first = world.step(id);
  await world.tick();

  expect(world.askedLogs).toEqual([`${id}/${BROKEN}`]);
  const second = world.launched[1];
  expect(second?.options.source).toEqual({ kind: 'workspace_of', previous: first.id });
  expect(second?.session).toMatchObject({ source_ref: first.branch_name, branch_name: first.branch_name });
  expect(second?.prompt).toMatch(/^Implement it\./);
  expect(second?.prompt).toContain(`<check-log>\n${LOG}\n</check-log>`);
  expect(second?.prompt).toContain(BROKEN);
  expect(world.statesOf([id])).toEqual(['running']);
  expect(world.stageOf(id)).toBe('work');
  expect(world.runs.stepSessions(id).map(({ orchestrator }) => orchestrator?.step_id)).toEqual(['implement', 'implement']);

  world.end(id, { commit: FIXED });
  await world.tick();
  await world.tick();
  expect(world.stageOf(id)).toBe('checks');
  expect(world.statesOf([id])).toEqual(['running']);
  const commits = world.stored.database.all(sql`SELECT commit_sha, checks_passed FROM run_commits ORDER BY rowid`);
  expect(commits.map(({ commit_sha, checks_passed }) => [commit_sha, checks_passed])).toEqual([
    [BROKEN, 0],
    [FIXED, null],
  ]);

  world.judge(true, FIXED);
  await world.tick();
  expect(world.statesOf([id])).toEqual(['completed']);
  expect(world.stageOf(id)).toBe('review');
  expect(world.launched).toHaveLength(2);
});

it('a run that stays red fails after the round cap with its reason', async () => {
  const { world, id } = await startedWorld();
  for (let round = 1; round <= 7; round += 1) {
    await world.endRound(id, false, { commit: BROKEN, conversation: null });
    await world.tick();
  }
  const failure = { kind: 'rounds_exhausted', step_id: 'implement', rounds: 7, cause: 'checks' };
  expect(world.runs.getRun(id)).toMatchObject({ state: 'failed', failure });
  expect(world.launched).toHaveLength(7);
});

it('a missing log still sends the run back to work', async () => {
  const { world } = await redWorld();
  world.checkLog = null;
  await world.tick();
  expect(world.launched[1]?.prompt).toContain('log of the failed checks is not available');
});

it('a run whose project is not checked completes without waiting or looping', async () => {
  const { world, id } = await startedWorld();
  world.isChecked = false;
  await world.endRound(id, false, { commit: BROKEN });
  await world.tick();
  expect(world.statesOf([id])).toEqual(['completed']);
  expect(world.launched).toHaveLength(1);
});

it('a removed container does not strand a run waiting for its verdict', async () => {
  const { world, id } = await startedWorld();
  world.end(id, { commit: FIXED });
  await world.tick();
  expect(world.stageOf(id)).toBe('checks');
  world.computer.during = (call) => {
    if (call === 'mayStillRun') throw new ExpectedError('no such container');
  };
  await world.tick();
  world.judge(true);
  await world.tick();
  expect(world.statesOf([id])).toEqual(['completed']);
  expect(world.errors).toEqual([]);
});

it('a run that needs approval waits for the verdict then asks once', async () => {
  const { world, id } = await startedWorld(GATED);
  world.end(id, { commit: FIXED });
  await world.tick();
  await world.tick();
  expect(world.statesOf([id])).toEqual(['running']);
  world.judge(true);
  await world.tick();
  expect(world.statesOf([id])).toEqual(['waiting_input']);
  await world.decisions.approve(id, world.step(id).id);
  await world.tick();
  expect(world.statesOf([id])).toEqual(['completed']);
});

it('green work stands in you only while it waits for you', async () => {
  const { world, id } = await startedWorld(GATED);
  await world.endRound(id, true, { commit: FIXED });
  expect(world.stageOf(id)).toBe('checks');
  await world.tick();
  expect(world.stageOf(id)).toBe('review');
  await world.cancel(id);
  expect(world.stageOf(id)).toBe('checks');
});

it.each([true, false])('work that goes back keeps the graphics it started with: %s', async (needs_graphics) => {
  const { world, id } = await startedWorld();
  world.stored.database.run(sql`UPDATE sessions SET needs_graphics = ${needs_graphics}`);
  await world.endRound(id, false, { commit: BROKEN, conversation: null });
  await world.tick();
  expect(world.launched).toHaveLength(2);
  expect(world.launched[1]?.session.needs_graphics).toBe(needs_graphics);
});

function breakOneWrite(world: MovingWorld, broken: number, moment: 'before' | 'after'): { writes: number } {
  const counted = { writes: 0 };
  const update = world.runs.updateRun.bind(world.runs);
  world.runs.updateRun = (run: OrchestratorRun) => {
    counted.writes += 1;
    const breaks = counted.writes === broken;
    if (breaks && moment === 'before') throw new ExpectedError('disk full');
    update(run);
    if (breaks) throw new ExpectedError('cut off after the write');
  };
  return counted;
}

const unlessExpected = (error: unknown): void => {
  if (!(error instanceof ExpectedError)) throw error;
};

it.each([1, 2, 3].flatMap((broken) => (['before', 'after'] as const).map((moment) => [broken, moment] as const)))(
  'a run starts one agent and ends only after your approval: %i, %s',
  async (broken, moment) => {
    const world = new MovingWorld();
    world.isChecked = false;
    const counted = breakOneWrite(world, broken, moment);
    const id = idOf(50);
    await world.queue.start(GATED, { node_id: ID, project_id: ID, key: id, tags: [] }).catch(unlessExpected);
    const approved = new Set<string>();
    for (let round = 0; round < 20; round += 1) {
      const last = world.runs.stepSessions(id).at(-1);
      if (last?.state === 'running') world.end(id);
      if (world.runs.getRun(id).state === 'waiting_input' && last !== undefined) {
        approved.add(last.id);
        await world.decisions.approve(id, last.id).catch(unlessExpected);
      } else await world.tick().catch(unlessExpected);
    }
    expect(counted.writes).toBeGreaterThanOrEqual(broken);
    const steps = world.runs.stepSessions(id);
    if (broken === 1 && moment === 'before') {
      expect([world.runs.getRun(id).state, steps]).toEqual(['failed', []]);
      return;
    }
    expect(world.statesOf([id])).toEqual(['completed']);
    expect(steps.map(({ orchestrator }) => orchestrator?.step_id)).toEqual(['implement']);
    expect(approved.size).toBe(1);
  },
);

async function cutOffWorld(): Promise<{ world: MovingWorld; id: string }> {
  const world = new MovingWorld();
  const id = idOf(50);
  const snapshot_id = world.runs.getRun(await world.start()).snapshot_id;
  world.runs.createRun(aRun(50, { snapshot_id, state: 'running', current_step_id: 'implement' }));
  return { world, id };
}

it('a first step that was cut off waits for podman', async () => {
  const { world, id } = await cutOffWorld();
  world.computer.available = false;
  await world.tick();
  expect([world.statesOf([id]), world.runs.stepSessions(id)]).toEqual([['running'], []]);
  world.computer.available = true;
  await world.tick();
  expect(world.runs.stepSessions(id).map(({ orchestrator }) => orchestrator?.step_id)).toEqual(['implement']);
  await world.tick();
  expect(world.runs.stepSessions(id)).toHaveLength(1);
});

it('a first step that was cut off waits for the next start of nightdokk', async () => {
  const { world, id } = await cutOffWorld();
  world.isStopping = true;
  await expect(world.tick()).rejects.toThrow(StoppingError);
  expect([world.statesOf([id]), world.runs.stepSessions(id)]).toEqual([['running'], []]);
  expect(world.errors).toEqual([]);
});

it.each(['signed out', 'no copy'] as const)('a lost first session waits in the queue and takes no place: %s', async (reason) => {
  const { world, id } = await cutOffWorld();
  world.providers = new Set(['codex', 'claude']);
  if (reason === 'signed out') world.signInHold.of = (provider) => (provider === 'codex' ? SIGNED_OUT : null);
  else world.folderOf = (run) => Promise.resolve(run.id === id ? SIGNED_OUT : 'owner');
  const others = [await world.start(OTHER), await world.start(OTHER)];
  await world.tick();
  expect(world.runs.stepSessions(id)).toEqual([]);
  expect(world.statesOf([id])).toEqual(['queued']);
  expect(world.statesOf(others)).toEqual(['running', 'running']);
});

it('a lost first session that cannot start fails the run with its reason', async () => {
  const { world, id } = await cutOffWorld();
  world.failNextStart = new ExpectedError('no such mount');
  await world.tick();
  const failure = { kind: 'launch_failed', step_id: 'implement', error: 'no such mount' };
  expect(world.runs.getRun(id)).toMatchObject({ state: 'failed', failure });
  expect(world.errors).toEqual([]);
});

it('a lost first session that is not saved as failed keeps its run waiting', async () => {
  const { world, id } = await cutOffWorld();
  world.failNextStart = new UnsavedFailedStartError('no such image');
  await world.tick();
  expect(world.errors).toHaveLength(1);
  await world.tick();
  expect(world.errors).toHaveLength(1);
  expect([world.statesOf([id]), world.step(id).state]).toEqual([['running'], 'provisioning']);
  world.changeStep(id, { state: 'failed' });
  await world.tick();
  expect(world.runs.getRun(id)).toMatchObject({ state: 'failed', failure: { kind: 'step_failed' } });
});

it.each([true, false])('a run whose profile cannot be read does not stop the others: %s', async (cutOff) => {
  const world = new MovingWorld();
  world.isChecked = false;
  const broken = await world.start(create(RunProfile, { ...GATED, name: 'other' }));
  if (cutOff) {
    world.stored.database.run(sql`DELETE FROM sessions WHERE orchestrator_run_id = ${broken}`);
    world.containers.length = 0;
  } else world.end(broken);
  const after = await world.start(GATED);
  world.end(after);
  world.storeProfile(broken, '{}');
  await world.tick();
  expect(world.statesOf([after])).toEqual(['waiting_input']);
  const kind = cutOff ? 'launch_failed' : 'profile_unreadable';
  expect(world.runs.getRun(broken)).toMatchObject({ state: 'failed', failure: { kind } });
});

const NO_STEPS = '{"version": 1, "name": "build", "steps": []}';
const CHANGED = 'sha256 does not match payload_json digest';
const DAMAGE = {
  changed: { payload: '{}', sha256: null, error: CHANGED },
  "against today's rules": { payload: NO_STEPS, sha256: sha256Of(NO_STEPS), error: "The workflow has no step 'implement'" },
  'not text': { payload: '{\uFFFD', sha256: null, error: CHANGED },
};
const DAMAGED = Object.entries(DAMAGE);

it.each(DAMAGED.flatMap(([name, damage]) => (['completed', 'failed'] as const).map((state) => [name, state, damage] as const)))(
  'a run whose profile cannot be read after the work fails with the reason: %s, %s',
  async (_name, state, { payload, sha256, error }) => {
    const { world, id } = await startedWorld();
    world.isChecked = false;
    world.end(id, { commit: FIXED, state });
    world.storeProfile(id, payload, sha256);
    await world.tick();
    await world.tick();
    expect(world.shown(id)).toMatchObject({ state: 'failed', reason: { kind: 'profile_unreadable', error } });
    expect(world.launched).toHaveLength(1);
    expect(world.step(id).branch_fetch?.kind).toBe('fetched');
    expect(world.errors).toEqual([]);
  },
);

it('an agent that still works is left alone when its profile cannot be read', async () => {
  const { world, id } = await startedWorld();
  world.storeProfile(id, '{}');
  await world.tick();
  expect([world.runs.getRun(id).state, world.step(id).state]).toEqual(['running', 'running']);
  world.end(id);
  await world.tick();
  expect([world.runs.getRun(id).state, world.step(id).state]).toEqual(['failed', 'completed']);
});

it('a database that does not answer is asked again', async () => {
  const { world, id } = await startedWorld();
  world.isChecked = false;
  world.end(id);
  const getSnapshot = world.snapshots.getSnapshot.bind(world.snapshots);
  world.snapshots.getSnapshot = () => {
    throw new Error('database is locked');
  };
  await world.tick();
  expect(world.statesOf([id])).toEqual(['running']);
  expect(world.errors).toEqual([{ message: `Workflow run ${id} could not move on`, error: new Error('database is locked') }]);
  expect(world.launched).toHaveLength(1);
  world.snapshots.getSnapshot = getSnapshot;
  await world.tick();
  expect(world.statesOf([id])).toEqual(['completed']);
});

it('a step sent back to work goes over the limit and the queue neither jumps nor stalls', async () => {
  const { world, id } = await startedWorld();
  const [, last = ''] = await world.startMany(2);
  const [startedEarly = '', waiting = ''] = await world.startMany(2);
  await world.endRound(id, false, { commit: BROKEN, conversation: null });
  await world.tick();
  expect(world.runs.stepSessions(id)).toHaveLength(2);
  expect(world.statesOf([id, startedEarly, waiting])).toEqual(['running', 'running', 'queued']);

  await world.endRound(id, true, { commit: FIXED });
  await world.tick();
  expect(world.statesOf([id, waiting])).toEqual(['completed', 'queued']);
  world.end(last);
  await world.tick();
  expect(world.statesOf([waiting])).toEqual(['running']);
});

it('runs whose profile cannot be read give their places to the queue', async () => {
  const world = new MovingWorld();
  const working = await world.startMany(3);
  const healthy = await world.start(GATED);
  for (const id of working) world.end(id);
  world.storeProfile(working[0] ?? '', '{}');
  await world.tick();
  expect(world.statesOf(working)).toEqual(repeated('failed', 3));
  expect(world.statesOf([healthy])).toEqual(['running']);
});

it('work that comes back and cannot launch fails the run', async () => {
  const { world, id } = await redWorld();
  world.computer.diskFull = true;
  await world.tick();
  const failure = { kind: 'launch_failed', step_id: 'implement', error: 'disk full' };
  expect(world.runs.getRun(id)).toMatchObject({ state: 'failed', failure });
  expect(world.runs.stepSessions(id)).toHaveLength(1);
});

it('a run fails once its session is saved as failed', async () => {
  const { world, id } = await startedWorld();
  world.sessions.updateSession(changeSession(world.step(id), { state: 'failed' }));
  await world.tick();
  expect(world.statesOf([id])).toEqual(['running']);
  world.containers.length = 0;
  await world.tick();
  expect(world.runs.getRun(id)).toMatchObject({ state: 'failed', failure: { kind: 'step_failed' } });
});

it('a commit counts as handed over only when its agent completed', async () => {
  const { world, id } = await startedWorld();
  world.end(id, { commit: BROKEN, state: 'failed' });
  await world.tick();
  expect(world.runs.runFacts(id)).toMatchObject({ head: BROKEN, handed_over: new Set() });
});

it('a run on GitHub publishes its commit, asks for approval once and follows the end there', async () => {
  const { world, id } = await startedWorld();
  world.request = REQUEST;
  world.end(id, { commit: FIXED });
  await world.tick();
  expect(world.askedHeads.at(-1)).toEqual([id, FIXED]);
  expect([world.published, world.statesOf([id])]).toEqual([[`${id}/${FIXED}`], ['running']]);
  world.request = { ...REQUEST, wanted: FIXED };
  world.judge(true);
  await world.tick();
  await world.tick();
  expect([world.published, world.statesOf([id])]).toEqual([[`${id}/${FIXED}`], ['waiting_input']]);
  expect(world.errors).toEqual([]);
  world.request = { ...REQUEST, wanted: FIXED, state: 'merged' };
  await world.tick();
  expect(world.statesOf([id])).toEqual(['completed']);
});

it('a run that waited for you is running as soon as its return is saved', async () => {
  const { world, id } = await startedWorld();
  world.request = REQUEST;
  await world.endRound(id, true, { commit: FIXED });
  world.request = { ...REQUEST, wanted: FIXED };
  await world.tick();
  expect(world.statesOf([id])).toEqual(['waiting_input']);
  const transaction = world.sessions.transaction.bind(world.sessions);
  const saved: unknown[] = [];
  world.sessions.transaction = (work) => {
    const result = transaction(work);
    if (world.returnsOf(id).length > 0) saved.push(world.statesOf([id]));
    return result;
  };
  world.judge(false);
  await world.tick();
  expect(saved[0]).toEqual(['running']);
});

it('a run that waits for you without a pull request is not looked at again', async () => {
  const { world, id } = await startedWorld(GATED);
  world.isChecked = false;
  await world.endRound(id, true);
  expect(world.statesOf([id])).toEqual(['waiting_input']);
  const asked = world.computer.asked.length;
  await world.tick();
  expect(world.computer.asked.slice(asked)).toEqual(['facts']);
});

it('only the runs of the asked computer move on', async () => {
  const world = new MovingWorld();
  world.isChecked = false;
  world.addSecondNode();
  const there = await world.start(WORK, SECOND_NODE);
  world.end(there);
  await world.tick();
  expect(world.statesOf([there])).toEqual(['running']);
  await world.tickOf(SECOND_NODE);
  expect(world.statesOf([there])).toEqual(['completed']);
});

it('a run that waits for you on another computer moves on only with that computer', async () => {
  const world = new MovingWorld();
  world.addSecondNode();
  const there = await world.start(GATED, SECOND_NODE);
  world.end(there, { commit: FIXED });
  await world.tickOf(SECOND_NODE);
  world.judge(true);
  await world.tickOf(SECOND_NODE);
  expect(world.statesOf([there])).toEqual(['waiting_input']);
  world.request = { ...REQUEST, wanted: FIXED, state: 'merged' };
  await world.tick();
  expect(world.statesOf([there])).toEqual(['waiting_input']);
  await world.tickOf(SECOND_NODE);
  expect(world.statesOf([there])).toEqual(['completed']);
});

it('checks that end while github is asked count in the same look', async () => {
  const { world, id } = await startedWorld();
  world.end(id, { commit: FIXED });
  await world.tick();
  world.computer.during = (call) => {
    if (call === 'facts') world.judge(true);
  };
  await world.tick();
  expect(world.statesOf([id])).toEqual(['completed']);
});

it('the base commit is recorded when the agent made none', async () => {
  const { world, id } = await startedWorld();
  world.end(id);
  await world.tick();
  expect(world.runs.runFacts(id).head).toBe(BASE);
});

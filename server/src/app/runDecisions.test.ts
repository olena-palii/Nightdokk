import { expect, it } from 'vitest';
import { ApprovalNotAppliedError, ApprovalNotCurrentError } from '../core/approvals.ts';
import { InvalidValueError, NodeUnavailableError, NotFoundError, StoppingError } from '../core/errors.ts';
import { create } from '../core/model.ts';
import { sha256Of } from '../core/project.ts';
import { RunProfile } from '../core/runProfile.ts';
import { sql } from '../database/sql.ts';
import { MovingWorld, startedWorld } from '../test/movingWorld.ts';
import { SECOND_NODE, WORK } from '../test/runWorld.ts';
import { idOf } from '../test/samples.ts';
import { aRun } from '../test/storedRuns.ts';

const GATED = create(RunProfile, { ...WORK, needs_approval: true });
const NOT_WAITING = 'Orchestrator run is not waiting for approval';

async function gatedWorld(): Promise<{ world: MovingWorld; id: string }> {
  const found = await startedWorld(GATED);
  found.world.isChecked = false;
  return found;
}

async function waitingWorld(): Promise<{ world: MovingWorld; id: string; shown: string }> {
  const { world, id } = await gatedWorld();
  world.end(id);
  await world.tick();
  expect(world.statesOf([id])).toEqual(['waiting_input']);
  return { world, id, shown: world.step(id).id };
}

const approvalOf = (world: MovingWorld, id: string) => {
  const run = world.shown(id);
  return 'approval' in run ? run.approval : undefined;
};

it('an approval completes the run and a repeated one is refused', async () => {
  const { world, id } = await gatedWorld();
  expect(approvalOf(world, id)).toBeNull();
  world.end(id);
  await world.tick();
  const shown = world.step(id).id;
  expect(approvalOf(world, id)).toEqual({ session_id: shown });
  expect(await world.decisions.approve(id, shown)).toMatchObject({ state: 'completed' });
  expect(approvalOf(world, id)).toBeNull();
  await expect(world.decisions.approve(id, shown)).rejects.toThrow(new InvalidValueError(NOT_WAITING));
  expect(world.runs.stepSessions(id)).toHaveLength(1);
});

it('two copies that arrive together complete the run once', async () => {
  const { world, id, shown } = await waitingWorld();
  world.computer.during = () => new Promise((resolve) => setImmediate(resolve));
  const answers = await Promise.allSettled([world.decisions.approve(id, shown), world.decisions.approve(id, shown)]);
  expect(answers).toMatchObject([
    { status: 'fulfilled', value: { state: 'completed' } },
    { status: 'rejected', reason: { message: NOT_WAITING } },
  ]);
  expect(world.runs.stepSessions(id)).toHaveLength(1);
});

it('a tick during an approval does not ask for it again', async () => {
  const { world, id, shown } = await waitingWorld();
  world.computer.during = () => new Promise((resolve) => setImmediate(resolve));
  const [approved] = await Promise.all([world.decisions.approve(id, shown), world.tick()]);
  expect(approved.state).toBe('completed');
  expect(world.statesOf([id])).toEqual(['completed']);
  expect(approvalOf(world, id)).toBeNull();
  expect(world.runs.stepSessions(id)).toHaveLength(1);
  expect(world.errors).toEqual([]);
});

it('an approval of an unknown attempt is refused', async () => {
  const { world, id } = await waitingWorld();
  await expect(world.decisions.approve(id, idOf(9))).rejects.toThrow(
    new ApprovalNotCurrentError('The run moved on, and newer work waits for your review'),
  );
  await expect(world.decisions.approve(idOf(9), idOf(9))).rejects.toThrow(NotFoundError);
  expect(world.runs.stepSessions(id)).toHaveLength(1);
  expect(world.statesOf([id])).toEqual(['waiting_input']);
});

it.each([true, false])('a cut off approval changes nothing and can be sent again: %s', async (saved) => {
  const { world, id, shown } = await waitingWorld();
  const updateRun = world.runs.updateRun.bind(world.runs);
  world.runs.updateRun = (run) => {
    if (saved) updateRun(run);
    throw new Error('cut off');
  };
  await expect(world.decisions.approve(id, shown)).rejects.toThrow('cut off');
  world.runs.updateRun = updateRun;
  await world.tick();
  expect(approvalOf(world, id)).toEqual({ session_id: shown });
  expect(await world.decisions.approve(id, shown)).toMatchObject({ state: 'completed' });
});

it('an approval of a run whose profile cannot be read fails the run', async () => {
  const { world, id, shown } = await waitingWorld();
  world.storeProfile(id, '{}');
  expect(await world.decisions.approve(id, shown)).toMatchObject({ state: 'failed' });
  expect(world.shown(id)).toMatchObject({
    state: 'failed',
    approval: null,
    reason: { kind: 'profile_unreadable', error: 'sha256 does not match payload_json digest' },
  });
  expect(world.runs.stepSessions(id)).toHaveLength(1);
});

const graph = (...steps: object[]): string =>
  JSON.stringify({
    version: 1,
    name: 'build',
    description: '',
    defaults: { provider: 'codex', mode: 'autonomous', max_retries: 0 },
    steps: steps.map((step) => ({ agent: 'coder', prompt: 'Implement it.', ...step })),
  });
const OLD_LAST = graph({ id: 'implement', human_gate: true, on_success: 'done' });
const OLD_MIDDLE = graph({ id: 'implement', human_gate: true, on_success: 'verify' }, { id: 'verify' });
const storeAsBefore = (world: MovingWorld, id: string, payload: string): void => world.storeProfile(id, payload, sha256Of(payload));

it('a run that waited during the update can still be approved', async () => {
  const { world, id, shown } = await waitingWorld();
  storeAsBefore(world, id, OLD_LAST);
  expect(await world.decisions.approve(id, shown)).toMatchObject({ state: 'completed' });
});

it('a run that worked during the update still waits for approval', async () => {
  const { world, id } = await gatedWorld();
  storeAsBefore(world, id, OLD_LAST);
  world.end(id);
  await world.tick();
  expect(world.statesOf([id])).toEqual(['waiting_input']);
});

it('an older workflow with more steps to go fails and says why', async () => {
  const { world, id, shown } = await waitingWorld();
  storeAsBefore(world, id, OLD_MIDDLE);
  expect(await world.decisions.approve(id, shown)).toMatchObject({
    state: 'failed',
    failure: { kind: 'profile_unreadable', error: expect.stringContaining('no longer runs workflows of several steps') as string },
  });
});

it.each([true, false])('an update between two steps does not skip the last one: %s', async (human_gate) => {
  const { world, id } = await gatedWorld();
  storeAsBefore(world, id, graph({ id: 'plan', on_success: 'implement' }, { id: 'implement', human_gate }));
  world.stored.database.run(sql`UPDATE sessions SET orchestrator_step_id = 'plan' WHERE orchestrator_run_id = ${id}`);
  expect(world.runs.getRun(id).current_step_id).toBe('implement');
  world.end(id);
  await world.tick();
  expect(world.shown(id)).toMatchObject({
    state: 'failed',
    approval: null,
    reason: { kind: 'profile_unreadable', error: expect.stringContaining("Step 'plan' is followed by another step") as string },
  });
});

it('a run queued before the update with a source starts from it', async () => {
  const { world, id } = await gatedWorld();
  await world.startMany(2, GATED);
  const queued = await world.start(create(RunProfile, { ...GATED, name: 'old' }));
  world.stored.database.run(sql`UPDATE orchestrator_runs SET source_ref = 'main' WHERE id = ${queued}`);
  world.end(id);
  await world.tick();
  expect(world.runs.stepSessions(queued).map(({ source_ref }) => source_ref)).toEqual(['main']);
});

it('an approval waits for podman and is refused on GitHub', async () => {
  const { world, id, shown } = await waitingWorld();
  world.computer.available = false;
  await expect(world.decisions.approve(id, shown)).rejects.toThrow(NodeUnavailableError);
  world.computer.available = true;
  const open = { state: 'open', wanted: null, has_work: true, has_conflict: false, may_fix_conflict: false } as const;
  world.request = { ...open, has_comments: false, is_merging: false };
  await expect(world.decisions.approve(id, shown)).rejects.toThrow('This run is approved with Approve & merge');
  expect(world.statesOf([id])).toEqual(['waiting_input']);
});

it('an approval that cannot be applied yet says so', async () => {
  const { world, id, shown } = await waitingWorld();
  world.isChecked = true;
  await expect(world.decisions.approve(id, shown)).rejects.toThrow(ApprovalNotAppliedError);
  expect(world.statesOf([id])).toEqual(['waiting_input']);
});

it('a cancel during the tick that fails the run waits for the tick', async () => {
  const { world, id } = await gatedWorld();
  world.end(id, { state: 'failed' });
  const cancels: Promise<unknown>[] = [];
  world.computer.during = (call) => {
    if (call === 'fetchBranch') cancels.push(world.outside(() => world.cancel(id)));
    return new Promise((resolve) => setImmediate(resolve));
  };
  await world.tick();
  await Promise.all(cancels);
  expect(cancels).toHaveLength(1);
  expect(world.runs.getRun(id)).toMatchObject({ state: 'cancelled', failure: { kind: 'step_failed' } });
  expect(world.archived).toEqual([world.step(id).id]);
});

it('a cancel waits for the look at the computer of its run', async () => {
  const world = new MovingWorld();
  world.isChecked = false;
  world.addSecondNode();
  const id = await world.start(GATED, SECOND_NODE);
  world.end(id, { state: 'failed' });
  const cancels: Promise<unknown>[] = [];
  world.computer.during = (call) => {
    if (call === 'fetchBranch') cancels.push(world.outside(() => world.cancel(id)));
    return new Promise((resolve) => setImmediate(resolve));
  };
  await world.tickOf(SECOND_NODE);
  await Promise.all(cancels);
  expect(cancels).toHaveLength(1);
  expect(world.runs.getRun(id)).toMatchObject({ state: 'cancelled', failure: { kind: 'step_failed' } });
});

it('an approval while nightdokk stops changes nothing', async () => {
  const { world, id, shown } = await waitingWorld();
  world.isStopping = true;
  await expect(world.decisions.approve(id, shown)).rejects.toThrow(StoppingError);
  expect(world.statesOf([id])).toEqual(['waiting_input']);
});

it('a failed run without a session can be cancelled', async () => {
  const { world, id } = await gatedWorld();
  const failure = { kind: 'launch_failed', step_id: 'implement', error: 'disk full' } as const;
  world.runs.createRun(aRun(50, { snapshot_id: world.runs.getRun(id).snapshot_id, state: 'failed', failure }));
  expect(await world.decisions.cancel(idOf(50))).toMatchObject({ state: 'cancelled', failure, current_step_id: null });
  expect(world.archived).toEqual([]);
});

it('a completed run is not cancelled', async () => {
  const { world, id } = await gatedWorld();
  const run = aRun(50, { snapshot_id: world.runs.getRun(id).snapshot_id, state: 'completed' });
  world.runs.createRun(run);
  await expect(world.decisions.cancel(run.id)).rejects.toThrow('The run is completed, so it cannot be cancelled');
  expect(world.runs.getRun(run.id)).toEqual(run);
});

it('a queued run that you cancel never starts', async () => {
  const { world, id } = await gatedWorld();
  world.runs.createRun(aRun(50, { snapshot_id: world.runs.getRun(id).snapshot_id }));
  await world.cancel(idOf(50));
  await world.tick();
  expect(world.statesOf([idOf(50)])).toEqual(['cancelled']);
  expect(world.runs.stepSessions(idOf(50))).toEqual([]);
});

it('a run that waits for your approval can be cancelled and not approved after', async () => {
  const { world, id, shown } = await waitingWorld();
  const cancelled = await world.decisions.cancel(id);
  await expect(world.decisions.approve(id, shown)).rejects.toThrow(NOT_WAITING);
  await world.tick(1000);
  expect(await world.decisions.cancel(id)).toEqual(cancelled);
  expect(world.runs.getRun(id)).toEqual(cancelled);
  expect(world.step(id).state).toBe('completed');
  expect(world.stoppedMerges).toEqual([id]);
  expect(world.archived).toEqual([shown]);
});

it('a cancel that cannot be saved leaves the run failed and its sessions open', async () => {
  const { world, id } = await gatedWorld();
  world.end(id, { state: 'failed' });
  await world.tick();
  const failed = world.runs.getRun(id);
  const updateRun = world.runs.updateRun.bind(world.runs);
  world.runs.updateRun = () => {
    throw new Error('disk full');
  };
  await expect(world.cancel(id)).rejects.toThrow('disk full');
  world.runs.updateRun = updateRun;
  expect(world.runs.getRun(id)).toEqual(failed);
  expect(world.archived).toEqual([]);
  await world.cancel(id);
  expect(world.runs.getRun(id)).toMatchObject({ state: 'cancelled', failure: failed.failure });
});

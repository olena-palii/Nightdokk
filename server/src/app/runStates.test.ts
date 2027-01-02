import { expect, it } from 'vitest';
import { InvalidTransitionError } from '../core/errors.ts';
import { later } from '../core/time.ts';
import { RunWorld } from '../test/runWorld.ts';
import { NOW } from '../test/samples.ts';

async function startedRun() {
  const world = new RunWorld();
  const id = await world.start();
  world.passed = 5000;
  return { world, id, session: world.step(id).id };
}

it('a run that goes on keeps its session', async () => {
  const { world, id } = await startedRun();
  const changed = world.states.change(world.runs.getRun(id), { state: 'waiting_input', step_id: 'implement' });
  expect(changed).toMatchObject({ state: 'waiting_input', failure: null, updated_at: later(NOW, 5000) });
  expect(world.runs.getRun(id)).toEqual(changed);
  expect(world.archived).toEqual([]);
});

it.each([
  ['completed', 0],
  ['cancelled', 1],
] as const)('a run that is %s archives its sessions in the same transaction', async (state, stopped) => {
  const { world, id, session } = await startedRun();
  world.states.change(world.runs.getRun(id), { state, step_id: null });
  expect(world.runs.getRun(id)).toMatchObject({ state, current_step_id: null });
  expect(world.archived).toEqual([session]);
  expect(world.stoppedMerges).toEqual(Array.from({ length: stopped }, () => id));
});

it('a failed run keeps its session until it is cancelled, and then its failure', async () => {
  const { world, id, session } = await startedRun();
  const failure = { kind: 'step_failed', step_id: 'implement' } as const;
  const failed = world.states.change(world.runs.getRun(id), { state: 'failed', step_id: null, failure });
  expect(world.archived).toEqual([]);
  expect(world.states.change(failed, { state: 'cancelled', step_id: null, failure }).failure).toEqual(failure);
  expect(world.archived).toEqual([session]);
});

it('a step that is not allowed changes nothing', async () => {
  const { world, id } = await startedRun();
  const completed = world.states.change(world.runs.getRun(id), { state: 'completed', step_id: null });
  expect(() => world.states.change(completed, { state: 'running', step_id: 'implement' })).toThrow(InvalidTransitionError);
  expect(world.runs.getRun(id)).toEqual(completed);
});

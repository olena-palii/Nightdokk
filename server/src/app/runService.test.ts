import { expect, it } from 'vitest';
import { NotFoundError } from '../core/errors.ts';
import { create } from '../core/model.ts';
import { TERMINAL_STATES } from '../core/stateMachine.ts';
import type { RunQuery } from '../core/run.ts';
import { TokenCounts } from '../core/usage.ts';
import { SqliteRunRepository } from '../database/runs.ts';
import { RunWorld } from '../test/runWorld.ts';
import { ID, idOf } from '../test/samples.ts';
import { RunService } from './runService.ts';

const WORKFLOWS: RunQuery = { limit: 50, project_id: null, before: null, kind: 'workflow', asking: false };
const ONE = create(TokenCounts, { input_tokens: 1, output_tokens: 2, cache_read_tokens: 3, cache_write_tokens: 4 });
const TWO = create(TokenCounts, { input_tokens: 10, output_tokens: 20, cache_read_tokens: 30, cache_write_tokens: 40 });

const serviceOf = (world: RunWorld, usage: ReadonlyMap<string | null, TokenCounts> = new Map()): RunService =>
  new RunService({
    runs: new SqliteRunRepository(world.stored.database),
    sessions: world.sessions,
    usage: { usageByModel: () => usage },
    nodes: world.nodes,
    queue: world.queue,
  });

it('every unfinished run says that podman is down until it answers', async () => {
  const world = new RunWorld();
  const [first = ''] = await world.startMany(4);
  world.finish(first);
  await world.tick();
  const service = serviceOf(world);
  const before = service.listRuns(WORKFLOWS);
  expect(before.map(({ state }) => state).sort()).toEqual(['completed', 'running', 'running', 'running']);

  world.computer.available = false;
  for (const { state, reason } of service.listRuns(WORKFLOWS)) {
    expect(reason).toEqual(TERMINAL_STATES.has(state) ? null : { kind: 'node_unavailable' });
  }
  world.computer.available = true;
  expect(service.listRuns(WORKFLOWS)).toEqual(before);
});

it('a queued run says what holds it, unless podman is down', async () => {
  const world = new RunWorld();
  world.computer.diskFull = true;
  const held = await world.start();
  const service = serviceOf(world);
  expect(service.getRun(held)).toMatchObject({ state: 'queued', reason: null });
  await world.tick();
  const [hold] = world.queue.queueHolds(ID);
  expect(hold).toBeDefined();
  expect(service.getRun(held).reason).toEqual({ kind: 'held', hold });
  world.computer.available = false;
  expect(service.getRun(held).reason).toEqual({ kind: 'node_unavailable' });
});

it('a run that does not exist is not found', () => {
  expect(() => serviceOf(new RunWorld()).getRun(idOf(9))).toThrow(new NotFoundError(`Run not found: ${idOf(9)}`));
});

it('the tokens of a session are counted for each model and together', () => {
  const service = serviceOf(
    new RunWorld(),
    new Map([
      ['opus', ONE],
      [null, TWO],
    ]),
  );
  expect(service.sessionUsage(ID)).toEqual({
    by_model: [
      { ...ONE, model: 'opus' },
      { ...TWO, model: null },
    ],
    totals: { input_tokens: 11, output_tokens: 22, cache_read_tokens: 33, cache_write_tokens: 44 },
  });
  expect(() => service.sessionUsage(idOf(9))).toThrow(NotFoundError);
});

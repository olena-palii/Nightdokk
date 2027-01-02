import { expect, it, vi } from 'vitest';
import { NodeUnavailableError } from '../../core/errors.ts';
import type { ContainerReading, Executor } from '../../core/executor.ts';
import type { Sql } from '../../database/sql.ts';
import { sql } from '../../database/sql.ts';
import { featureApi } from '../../test/featureApi.ts';
import { ID, idOf } from '../../test/samples.ts';
import { aRun, storedRuns } from '../../test/storedRuns.ts';
import { resourceUsageRoutes } from './feature.ts';
import { SqliteResourceUsageRepository } from './repository.ts';
import { ResourceUsage } from './resourceUsage.ts';

const SECOND = 1_000_000;
const CEILING = { cpus: 2, memory_bytes: 4096 };

const reading = (seconds: number, cpu: number, memory_bytes: number, container = 'c1'): ContainerReading => ({
  container,
  session: ID,
  cpu_micros: cpu * SECOND,
  taken_micros: seconds * SECOND,
  memory_bytes,
});

class UsageWorld {
  readonly stored = storedRuns();
  readonly repository = new SqliteResourceUsageRepository(this.stored.database);
  readonly errors: unknown[] = [];
  readonly nodes: string[] = [];
  readings: ContainerReading[] = [];
  broken: Error | null = null;
  reads = 0;
  isWorking = true;
  usage = this.another();

  another(waiting?: ConstructorParameters<typeof ResourceUsage>[1]): ResourceUsage {
    const containers = {
      load: () => {
        this.reads += 1;
        return this.broken === null ? Promise.resolve(this.readings) : Promise.reject(this.broken);
      },
      ceiling: () => (this.broken === null ? Promise.resolve(CEILING) : Promise.reject(this.broken)),
    };
    const of = (node: string): Executor => {
      this.nodes.push(node);
      return { containers } as unknown as Executor;
    };
    const log = { info: vi.fn(), warning: vi.fn(), error: (...told: unknown[]) => void this.errors.push(told) };
    const parts = { repository: this.repository, executors: { of }, nodeId: idOf(7), isWorking: () => this.isWorking, log };
    return new ResourceUsage(parts, waiting);
  }

  async sample(...readings: ContainerReading[]): Promise<void> {
    this.readings = readings;
    await this.usage.sample();
  }

  async measured(usage = this.usage): Promise<unknown[]> {
    const resources = await usage.ofRun(ID);
    if (resources?.sessions.length !== 1) throw new Error('Expected one session');
    const [load] = resources.sessions;
    const { current, peak } = load ?? {};
    return [current && [current.cpu, current.memory_bytes], [peak?.cpu, peak?.memory_bytes]];
  }
}

it('the cpu is the share since the sample before and the peak stays', async () => {
  const world = new UsageWorld();
  expect(await world.measured()).toEqual([null, [null, null]]);
  await world.sample(reading(10, 1, 500));
  expect(await world.measured()).toEqual([
    [null, 500],
    [null, 500],
  ]);
  await world.sample(reading(20, 16, 900));
  await world.sample(reading(30, 21, 700));
  expect(await world.measured()).toEqual([
    [0.5, 700],
    [1.5, 900],
  ]);
  await world.sample();
  expect(await world.measured()).toEqual([null, [1.5, 900]]);
  expect(await world.measured(world.another())).toEqual([null, [1.5, 900]]);
  expect(new Set(world.nodes)).toEqual(new Set([idOf(7)]));
});

it('a new container of a session starts without a cpu number', async () => {
  const world = new UsageWorld();
  await world.sample(reading(10, 8, 500));
  await world.sample(reading(20, 9, 300, 'c2'));
  expect(await world.measured()).toEqual([
    [null, 300],
    [null, 500],
  ]);
});

it.each([
  ['the same moment', reading(10, 3, 500), null],
  ['an earlier moment', reading(9, 3, 500), null],
  ['a counter that went back', reading(20, 1, 500), 0],
])('a second reading with %s gives no wrong cpu number', async (_, second, cpu) => {
  const world = new UsageWorld();
  await world.sample(reading(10, 2, 500));
  await world.sample(second);
  expect(await world.measured()).toEqual([
    [cpu, 500],
    [cpu, 500],
  ]);
});

it('a failed measurement shows nothing now and keeps the peak', async () => {
  const world = new UsageWorld();
  await world.sample(reading(10, 1, 500));
  world.broken = new NodeUnavailableError();
  await world.sample(reading(20, 2, 500));
  await world.sample(reading(30, 3, 500));
  expect(await world.measured()).toEqual([null, [null, 500]]);
  expect(world.errors).toEqual([['The load of the containers could not be measured', world.broken]]);
  world.broken = null;
  await world.sample(reading(40, 7, 400));
  expect(await world.measured()).toEqual([
    [null, 400],
    [null, 500],
  ]);
  world.broken = new NodeUnavailableError();
  await world.sample();
  expect(world.errors).toHaveLength(2);
});

it('a container without a saved session is not kept', async () => {
  const world = new UsageWorld();
  await world.sample({ ...reading(10, 1, 500), session: idOf(40) });
  expect(world.errors).toEqual([]);
  expect(world.stored.database.all(sql`SELECT session_id FROM session_resource_usage`)).toEqual([]);
});

it('nothing is measured while no agent works', async () => {
  const world = new UsageWorld();
  await world.sample(reading(10, 1, 500));
  world.isWorking = false;
  await world.sample(reading(20, 2, 500));
  expect(world.reads).toBe(1);
  expect(await world.measured()).toEqual([null, [null, 500]]);
  world.isWorking = true;
  await world.sample(reading(30, 3, 500));
  expect(await world.measured()).toEqual([
    [null, 500],
    [null, 500],
  ]);
});

it('a failure is not logged again after a time without agents', async () => {
  const world = new UsageWorld();
  world.broken = new NodeUnavailableError();
  await world.sample();
  world.isWorking = false;
  await world.sample();
  world.isWorking = true;
  await world.sample();
  expect(world.errors).toHaveLength(1);
});

it('a run answers with its load', async () => {
  const world = new UsageWorld();
  const ask = featureApi(resourceUsageRoutes(world.usage));
  const empty = { cpu: null, memory_bytes: null };
  expect(await ask('GET', `/api/runs/${ID}/resources`)).toEqual({
    status: 200,
    body: { ceiling: CEILING, sessions: [{ session_id: ID, current: null, peak: empty }] },
  });
  expect(await ask('GET', `/api/runs/${idOf(40)}/resources`)).toEqual({ status: 404, body: { detail: 'Run not found' } });
});

it('without the executor the page gets the last known ceiling, and none before the first answer', async () => {
  const world = new UsageWorld();
  world.broken = new NodeUnavailableError();
  expect((await world.usage.ofRun(ID))?.ceiling).toBeNull();
  world.broken = null;
  expect((await world.usage.ofRun(ID))?.ceiling).toEqual(CEILING);
  world.broken = new NodeUnavailableError();
  expect((await world.usage.ofRun(ID))?.ceiling).toEqual(CEILING);
  world.broken = new TypeError('broken code');
  await expect(world.usage.ofRun(ID)).rejects.toThrow('broken code');
});

it('a step of a workflow is not a run of its own', async () => {
  const world = new UsageWorld();
  const { database, runs } = world.stored;
  for (const number of [2, 3]) runs.createRun(aRun(number, { state: 'running' }));
  database.run(sql`UPDATE sessions SET orchestrator_run_id = ${idOf(2)}, orchestrator_step_id = 'step'`);
  expect(await world.usage.ofRun(ID)).toBeNull();
  expect((await world.usage.ofRun(idOf(2)))?.sessions.map(({ session_id }) => session_id)).toEqual([ID]);
  expect((await world.usage.ofRun(idOf(3)))?.sessions).toEqual([]);
});

it('a reading is not shown before its peak is saved', async () => {
  const world = new UsageWorld();
  const seen: Promise<unknown>[] = [];
  const save = world.repository.raisePeaks.bind(world.repository);
  vi.spyOn(world.repository, 'raisePeaks').mockImplementation((loads) => {
    seen.push(world.measured());
    save(loads);
    seen.push(world.measured());
  });
  await world.sample(reading(10, 1, 500));
  seen.push(world.measured());
  expect(await Promise.all(seen)).toEqual([
    [null, [null, null]],
    [null, [null, 500]],
    [
      [null, 500],
      [null, 500],
    ],
  ]);
});

it('a peak that could not be saved is not shown as current', async () => {
  const world = new UsageWorld();
  vi.spyOn(world.repository, 'raisePeaks').mockImplementation(() => {
    throw new Error('disk full');
  });
  await world.sample(reading(10, 1, 500));
  expect(await world.measured()).toEqual([null, [null, null]]);
  expect(world.errors).toHaveLength(1);
});

it('samples start ten seconds apart however long they take', async () => {
  const world = new UsageWorld();
  const stopped = new AbortController();
  const asked: number[] = [];
  const takes = [3000, 14_000, 1000, 9000];
  let now = 0;
  const pause = (milliseconds: number) => {
    asked.push(milliseconds);
    now += milliseconds;
    if (asked.length > takes.length) stopped.abort();
    return Promise.resolve();
  };
  const usage = world.another({ now: () => now, pause });
  const sample = vi.spyOn(usage, 'sample').mockImplementation(() => {
    now += takes[asked.length - 1] ?? 0;
    return Promise.resolve();
  });
  await usage.run(stopped.signal);
  expect(asked).toEqual([10_000, 7000, 6000, 9000, 1000]);
  expect(sample).toHaveBeenCalledTimes(4);
});

it('the measurement ends with the stop, also while it waits', async () => {
  const world = new UsageWorld();
  const stopped = new AbortController();
  const running = world.usage.run(stopped.signal);
  stopped.abort();
  await running;
  expect(world.reads).toBe(0);
});

it.each(['hasWorkingSession', 'listRunningSessions'] as const)('asking which agents work does not read every session: %s', (ask) => {
  const { database, sessions } = storedRuns();
  const asked: Sql[] = [];
  for (const read of ['all', 'get'] as const) {
    const real = database[read].bind(database) as (query: Sql) => never;
    vi.spyOn(database, read).mockImplementation((query) => {
      asked.push(query);
      return real(query);
    });
  }
  sessions[ask]();
  vi.restoreAllMocks();
  const [query, ...more] = asked;
  if (query === undefined || more.length > 0) throw new Error('Expected one question');
  const plan = database.all(sql`EXPLAIN QUERY PLAN ${query}`).map(({ detail }) => String(detail));
  expect(plan.some((step) => step.includes('sessions_by_state'))).toBe(true);
  expect(plan).not.toContain('SCAN sessions');
});

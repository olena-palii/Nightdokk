import { spawnSync } from 'node:child_process';
import { setImmediate } from 'node:timers/promises';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ExecutorFailedError, NodeTimeoutError, NodeUnavailableError } from '../../core/errors.ts';
import type { Outcome } from '../../test/orders.ts';
import { CheckWorld, COMMIT, harmfulGitSettings, RUN, worldWithGit } from '../../test/checkWorld.ts';
import { podmanOnPath } from '../../test/podmanProgram.ts';
import { withoutOwnGitSettings } from '../../test/realExecutor.ts';
import { ID, idOf } from '../../test/samples.ts';
import { inserted, sql } from '../../database/sql.ts';
import { CheckSet } from './models.ts';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const OTHER = 'b'.repeat(40);
const SCRIPT = [
  'exec 2>&1',
  `printf '%s\\n' '$ npm ci --prefix frontend' && npm ci --prefix frontend || exit 1`,
  `printf '%s\\n' '$ npm run check:frontend' && npm run check:frontend || exit 1`,
  `printf '%s\\n' '$ npm ci --prefix server' && npm ci --prefix server || exit 1`,
  `printf '%s\\n' '$ npm run check:server' && npm run check:server || exit 1`,
].join('\n');

const answering = (world: CheckWorld, answers: Partial<Record<string, Outcome[]>>): void => {
  world.podman.pause = (label) => Promise.resolve(answers[label]?.shift() ?? 'works');
};

const timesOf = (world: CheckWorld, label: string): number => world.calls.filter((call) => call === label).length;

describe('the verdict', () => {
  it('green checks on the handed over commit are saved as its verdict', async () => {
    const world = new CheckWorld();
    world.handOver();
    world.exitCode = 0;
    expect(world.stage()).toBe('checks');
    await world.tick();
    expect(world.verdicts()).toEqual([[RUN, COMMIT, 1]]);
    expect(world.calls).toEqual([
      'start check',
      `clone ${COMMIT} of ${ID} owner into check`,
      'create artifacts',
      'create',
      'start c1',
      'read c1',
      'inspect c1',
      'stop c1',
      'remove c1',
      'delete check',
    ]);
    const [order] = world.podman.orders;
    expect(order).toMatchObject({
      image: 'test-image',
      command: ['/bin/sh', '-c', SCRIPT],
      provider: null,
      hosts: [],
      needs_graphics: false,
      owner: { kind: 'check' },
    });
    expect(order?.workspace).toEqual(order?.owner);
    expect(world.nodes).toEqual(new Set([idOf(7)]));
    expect(await world.logs.read(RUN, COMMIT)).toBe(`Checks of commit ${COMMIT}\nall green\nThe checks passed.\n`);
    expect(world.errors()).toEqual([]);
  });

  it('a red check sends the run back to work and keeps its log', async () => {
    const world = new CheckWorld();
    world.handOver();
    world.lines = ['$ npm run check:frontend', '1 test failed'];
    world.exitCode = 1;
    await world.tick();
    expect(world.stage()).toBe('work');
    const log = await world.logs.read(RUN, COMMIT);
    expect(log).toBe(`Checks of commit ${COMMIT}\n$ npm run check:frontend\n1 test failed\nA check failed.\n`);
  });

  it('the log is there before the verdict is saved', async () => {
    const world = new CheckWorld();
    world.handOver();
    world.exitCode = 1;
    const write = world.logs.write.bind(world.logs);
    const stages: string[] = [];
    vi.spyOn(world.logs, 'write').mockImplementation(async (...log) => {
      await write(...log);
      stages.push(world.stage());
    });
    await world.tick();
    expect([...stages, world.stage()]).toEqual(['checks', 'work']);
  });

  it.each([137, 143, 2, null])('a check set stopped in the middle records no verdict: %s', async (exitCode) => {
    const world = new CheckWorld();
    world.handOver();
    world.exitCode = exitCode;
    await world.tick();
    expect(world.stage()).toBe('checks');
    expect(world.calls).toContain('remove c1');
    const summary = `The checks stopped with exit code ${String(exitCode ?? 'None')}, so no verdict.`;
    expect(await world.logs.read(RUN, COMMIT)).toBe(`Checks of commit ${COMMIT}
all green
${summary}
`);
    expect(world.errors()).toEqual([`The checks of commit ${COMMIT} in run ${RUN} left no verdict`]);
  });

  it('a new commit needs its own verdict', async () => {
    const world = new CheckWorld();
    world.handOver();
    world.exitCode = 0;
    await world.tick();
    world.handOver(OTHER);
    expect(world.stage()).toBe('checks');
    world.exitCode = 1;
    await world.tick();
    expect(world.stage()).toBe('work');
    expect(world.verdicts()).toEqual([
      [RUN, COMMIT, 1],
      [RUN, OTHER, 0],
    ]);
    expect(world.calls.filter((call) => call.startsWith('clone')).map((call) => call.split(' ')[1])).toEqual([COMMIT, OTHER]);
  });

  it('a verdict is saved only for a commit that waits for one', () => {
    const world = new CheckWorld();
    const repository = world.repositoryOf();
    const pending = { run: RUN, commit: COMMIT, project: ID };
    expect(() => repository.recordVerdict(pending, true)).toThrow('is not waiting for a verdict');
    world.stored.runs.recordHead(RUN, COMMIT, { handedOver: false });
    expect(() => repository.recordVerdict(pending, true)).toThrow('is not waiting for a verdict');
    world.handOver();
    repository.recordVerdict(pending, false);
    expect(() => repository.recordVerdict(pending, true)).toThrow('is not waiting for a verdict');
    expect(world.verdicts()).toEqual([[RUN, COMMIT, 0]]);
  });
});

describe('what is checked', () => {
  it('a commit that is not handed over is not checked', async () => {
    const world = new CheckWorld();
    world.stored.runs.recordHead(RUN, COMMIT, { handedOver: false });
    await world.tick();
    expect(world.calls).toEqual([]);
    expect(world.stage()).toBe('work');
  });

  it('a run in another project is neither checked nor looped', async () => {
    const world = new CheckWorld();
    world.handOver();
    world.restart({ home: '/projects/elsewhere' });
    await world.tick();
    expect(world.calls).toEqual([]);
    expect(world.repositoryOf('/projects/elsewhere').isChecked(RUN)).toBe(false);
    expect(world.repositoryOf().isChecked(RUN)).toBe(true);
    expect(world.repositoryOf().isChecked(idOf(40))).toBe(false);
  });

  it('only open runs without a copy from GitHub are checked, the oldest first', () => {
    const world = new CheckWorld();
    world.addRun(6);
    world.addRun(5);
    world.addRun(3, { state: 'completed' });
    world.addRun(4, { state: 'cancelled' });
    world.addRun(8);
    for (const number of [6, 5, 3, 4, 8]) world.handOver(COMMIT, idOf(number));
    world.stored.database.run(sql`UPDATE orchestrator_runs SET state = 'failed' WHERE id = ${RUN}`);
    world.stored.database.run(sql`INSERT INTO run_copies ${inserted({ run_id: idOf(8), fetched_at: '2026-12-11T12:00:00.000Z' })}`);
    world.handOver();
    const pending = world.repositoryOf().pendingChecks();
    expect(pending.map(({ run }) => run)).toEqual([idOf(3), idOf(5), idOf(6)]);
    expect(pending[0]).toEqual({ run: idOf(3), commit: COMMIT, project: ID });
  });
});

describe('another try', () => {
  it('checks left without a verdict run again later and after a restart', async () => {
    const world = new CheckWorld();
    world.handOver();
    world.exitCode = 0;
    world.beforeEnd = () => Promise.reject(new NodeUnavailableError());
    await world.tick();
    expect(world.stage()).toBe('checks');
    expect(world.calls.slice(-3)).toEqual(['stop c1', 'remove c1', 'delete check']);
    world.beforeEnd = () => Promise.resolve();
    await world.tick();
    expect(timesOf(world, 'create')).toBe(1);
    world.restart();
    await world.tick();
    expect(world.verdicts()).toEqual([[RUN, COMMIT, 1]]);
    expect(timesOf(world, 'create')).toBe(2);
  });

  it('checks run again after the retry delay', async () => {
    const world = new CheckWorld();
    world.handOver();
    await world.tick();
    world.exitCode = 0;
    await world.tick(10 * MINUTE - 1);
    expect(world.stage()).toBe('checks');
    await world.tick(1);
    expect(world.verdicts()).toEqual([[RUN, COMMIT, 1]]);
  });

  it('a check that waits for its next try lets the next run go first', async () => {
    const world = new CheckWorld();
    world.addRun(3);
    world.handOver();
    world.handOver(OTHER, idOf(3));
    await world.tick();
    world.exitCode = 0;
    await world.tick();
    expect(world.verdicts()).toEqual([
      [RUN, COMMIT, null],
      [idOf(3), OTHER, 1],
    ]);
  });

  it.each(['start check', `clone ${COMMIT} of ${ID} owner into check`, 'create artifacts', 'create', 'remove c1', 'delete check'])(
    'a failure leaves no verdict, no container in use, and the next try works: %s',
    async (label) => {
      const world = new CheckWorld();
      world.handOver();
      world.exitCode = 0;
      answering(world, { [label]: ['refused'] });
      await world.tick();
      expect(world.verdicts()).toEqual([[RUN, COMMIT, null]]);
      expect(world.inUse.size).toBe(0);
      if (label !== 'start check') expect(world.calls.at(-1)).toBe('delete check');
      await world.tick(10 * MINUTE);
      expect(world.verdicts()).toEqual([[RUN, COMMIT, 1]]);
    },
  );
});

describe('the time limit', () => {
  it.each([0, 137])('checks that do not finish in time are red: %i', async (exitCode) => {
    const world = new CheckWorld();
    world.restart({ timeLimitMs: 0 });
    world.handOver();
    world.exitCode = exitCode;
    world.lines = ['still running'];
    void world.endsWhenStopped();
    await world.tick();
    expect(world.verdicts()).toEqual([[RUN, COMMIT, 0]]);
    expect(await world.logs.read(RUN, COMMIT)).toMatch(/still running\nThe checks did not finish within 0:00:00\.\n$/);
  });

  it('checks that ended in time stay green while their log is still read', async () => {
    const world = new CheckWorld();
    world.restart({ timeLimitMs: 0 });
    world.handOver();
    world.exitCode = 0;
    const timeIsUp = Promise.withResolvers<undefined>();
    world.podman.pause = (label) => {
      if (label === 'inspect c1' || label === 'stop c1') timeIsUp.resolve(undefined);
      return Promise.resolve('works');
    };
    world.beforeEnd = () => {
      world.podman.set('c1', { running: false });
      return timeIsUp.promise;
    };
    await world.tick();
    expect(world.verdicts()).toEqual([[RUN, COMMIT, 1]]);
    expect(await world.logs.read(RUN, COMMIT)).toMatch(/The checks passed\.\n$/);
  });

  it('checks are stopped at the limit also when nobody can look at them', async () => {
    const world = new CheckWorld();
    world.restart({ timeLimitMs: 0 });
    world.handOver();
    world.exitCode = 137;
    world.podman.pause = (label) => Promise.resolve(label === 'inspect c1' && !world.calls.includes('stop c1') ? 'refused' : 'works');
    void world.endsWhenStopped();
    await world.tick();
    expect(world.verdicts()).toEqual([[RUN, COMMIT, 0]]);
    expect(world.errors()).toEqual(['Could not look at check container c1']);
  });

  it('the limit is an hour in which the computer is awake', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const world = new CheckWorld();
    world.handOver();
    world.exitCode = 137;
    const reading = world.endsWhenStopped();
    await world.checks.tick();
    await reading;
    const pass = async (milliseconds: number): Promise<void> => {
      world.passed += milliseconds;
      await vi.advanceTimersByTimeAsync(milliseconds);
    };
    world.asleep = 30 * MINUTE;
    await pass(60 * MINUTE);
    await pass(30 * MINUTE - 1);
    expect(world.calls).not.toContain('stop c1');
    await pass(1);
    await Promise.all(world.jobs);
    expect(vi.getTimerCount()).toBe(0);
    vi.useRealTimers();
    expect(world.verdicts()).toEqual([[RUN, COMMIT, 0]]);
    expect(await world.logs.read(RUN, COMMIT)).toMatch(/within 1:00:00\.\n$/);
  });

  it('checks that end in time leave no timer behind', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const world = new CheckWorld();
    world.handOver();
    world.exitCode = 0;
    await world.tick();
    expect(vi.getTimerCount()).toBe(0);
    vi.useRealTimers();
    expect(world.verdicts()).toEqual([[RUN, COMMIT, 1]]);
  });
});

describe('the container', () => {
  it.each([true, false])('a check container is in use until it is removed or its start failed: %s', async (startFails) => {
    const world = new CheckWorld();
    world.handOver();
    world.exitCode = 0;
    const seen: unknown[] = [];
    world.podman.pause = (label) => {
      seen.push([label, world.inUse.has(world.podman.orders[0]?.owner.id ?? '')]);
      return Promise.resolve(startFails && label === 'start c1' ? 'refused' : 'works');
    };
    await world.tick();
    const last = startFails ? 'discard c1' : 'remove c1';
    expect(seen).toContainEqual(['start c1', true]);
    expect(seen).toContainEqual([last, true]);
    expect(seen).toContainEqual(['delete check', false]);
    expect(world.podman.all.size).toBe(0);
  });

  it('a failed stop still removes the container and keeps the verdict', async () => {
    const world = new CheckWorld();
    world.handOver();
    world.exitCode = 0;
    answering(world, { 'stop c1': ['refused'] });
    await world.tick();
    expect(world.verdicts()).toEqual([[RUN, COMMIT, 1]]);
    expect(world.calls).toContain('remove c1');
    expect(world.errors()).toEqual(['Could not stop check container c1']);
  });

  it('a start whose answer is lost does not leave a second container', async () => {
    const world = new CheckWorld();
    world.handOver();
    world.exitCode = 0;
    answering(world, { create: ['lost'], 'start c1': ['lost'] });
    await world.tick();
    expect(world.verdicts()).toEqual([[RUN, COMMIT, 1]]);
    expect([...world.podman.starts]).toEqual([['c1', 1]]);
    expect(world.podman.all.size).toBe(0);
  });

  it('no check container starts while Nightdokk stops', async () => {
    const world = new CheckWorld();
    world.handOver();
    world.exitCode = 0;
    world.starts.stop(0);
    await world.tick();
    expect(world.calls).not.toContain('create');
    expect(world.stage()).toBe('checks');
    expect(world.errors()).toEqual([]);
  });

  it('only one check set runs at a time', async () => {
    const world = new CheckWorld();
    world.addRun(3);
    world.handOver();
    world.handOver(COMMIT, idOf(3));
    world.exitCode = 0;
    await world.checks.tick();
    await world.checks.tick();
    expect(world.jobs).toHaveLength(1);
    await Promise.all(world.jobs);
    await world.checks.tick();
    expect(world.jobs).toHaveLength(2);
    await Promise.all(world.jobs);
    expect(world.verdicts()).toEqual([
      [RUN, COMMIT, 1],
      [idOf(3), COMMIT, 1],
    ]);
  });
});

async function cancelsDuring(during: 'clone' | 'create'): Promise<void> {
  const world = new CheckWorld();
  world.handOver();
  world.exitCode = 0;
  world.podman.pause = (label) => {
    if (label.startsWith(during)) world.cancel();
    return Promise.resolve('works');
  };
  await world.tick();
  expect(world.podman.starts.size).toBe(0);
  expect(timesOf(world, 'create')).toBe(during === 'clone' ? 0 : 1);
  expect(world.podman.all.size).toBe(0);
  expect(world.calls.at(-1)).toBe('delete check');
  expect(world.verdicts()).toEqual([[RUN, COMMIT, null]]);
  expect(world.errors()).toEqual([]);
  world.podman.pause = () => Promise.resolve('works');
  world.addRun(3);
  world.handOver(COMMIT, idOf(3));
  await world.tick();
  expect(world.podman.starts.size).toBe(1);
}

describe('a cancelled run', () => {
  it.each([false, true])('the checks of a cancelled run stop and make room for the next: %s', async (stopFails) => {
    const world = new CheckWorld();
    world.handOver();
    world.exitCode = 137;
    if (stopFails) answering(world, { 'stop c1': ['refused'] });
    const reading = world.endsWhenStopped();
    await world.checks.tick();
    await reading;
    await world.checks.tick();
    expect(timesOf(world, 'stop c1')).toBe(0);
    world.cancel();
    await world.checks.tick();
    if (stopFails) {
      await world.checks.tick();
      expect(timesOf(world, 'stop c1')).toBe(1);
      world.passed += 10 * SECOND;
      await world.checks.tick();
    }
    await Promise.all(world.jobs);
    expect(world.podman.all.size).toBe(0);
    expect(world.verdicts()).toEqual([[RUN, COMMIT, null]]);
    world.addRun(3);
    world.handOver(COMMIT, idOf(3));
    await world.tick();
    expect(timesOf(world, 'create')).toBe(2);
  });

  it('a container is removed only after the stop of a look has ended', async () => {
    const world = new CheckWorld();
    world.handOver();
    world.exitCode = 137;
    const reading = world.endsWhenStopped();
    const { pause } = world.podman;
    const held = Promise.withResolvers<undefined>();
    const inspected = Promise.withResolvers<undefined>();
    let stops = 0;
    world.podman.pause = async (label, arrives) => {
      const outcome = await pause(label, arrives);
      if (label === 'stop c1' && (stops += 1) === 1) await held.promise;
      if (label === 'inspect c1') inspected.resolve(undefined);
      return outcome;
    };
    await world.checks.tick();
    await reading;
    world.cancel();
    const look = world.checks.tick();
    await inspected.promise;
    await setImmediate();
    expect(timesOf(world, 'stop c1')).toBe(1);
    held.resolve(undefined);
    await look;
    await Promise.all(world.jobs);
    expect(world.calls.slice(-4)).toEqual(['inspect c1', 'stop c1', 'remove c1', 'delete check']);
  });

  it('checks do not start for a run that you cancel during the clone', () => cancelsDuring('clone'));

  it('checks do not start for a run that you cancel while the container is made', () => cancelsDuring('create'));
});

describe('the commit in real Git', () => {
  beforeEach(withoutOwnGitSettings);

  it('a manifest only in the checked commit unlocks no host', async () => {
    const { world, checkedOut, commitOnBranch } = await worldWithGit();
    const commit = commitOnBranch({ 'package.json': '{}' });
    world.handOver(commit);
    await world.tick();
    expect(checkedOut[0]?.files).toContain('package.json');
    expect(world.podman.orders.map(({ hosts }) => hosts)).toEqual([[]]);
  });

  it('the checked commit is checked out without hooks filters or global config', async () => {
    const settings = harmfulGitSettings();
    const { world, checkedOut, commitOnBranch } = await worldWithGit();
    const commit = commitOnBranch({ '.gitattributes': '* filter=evil\n', 'code.txt': 'x\n' });
    expect(settings.leftBehind()).toEqual(['hooked']);
    settings.forget();
    world.handOver(commit);
    await world.tick();
    expect(checkedOut).toEqual([{ commit, files: expect.arrayContaining(['code.txt']) as unknown }]);
    expect(settings.leftBehind()).toEqual([]);
  });
});

it('the manifests of the owner unlock the hosts of their packages', async () => {
  const world = new CheckWorld();
  world.handOver();
  world.manifests = ['pyproject.toml', 'package.json'];
  await world.tick();
  expect(world.podman.orders[0]?.hosts).toEqual(['files.pythonhosted.org', 'pypi.org', 'registry.npmjs.org']);
});

it('a check set needs a command', () => {
  expect(() => new CheckSet([])).toThrow('at least one command');
  expect(() => new CheckSet([[]])).toThrow('at least one command');
});

it('a red command stops the script with the red exit code', () => {
  const script = new CheckSet([['true'], ['sh', '-c', 'echo wrong >&2; exit 7'], ['echo', 'never']]).script();
  const { status, stdout } = spawnSync('/bin/sh', ['-c', script], { encoding: 'utf8' });
  expect(status).toBe(1);
  expect(stdout).toBe("$ true\n$ sh -c 'echo wrong >&2; exit 7'\nwrong\n");
});

it.each([new NodeTimeoutError(), new ExecutorFailedError('the log is gone')])(
  'a log that cannot be read to its end gives no verdict: $message',
  async (error) => {
    const world = new CheckWorld();
    world.handOver();
    world.exitCode = 0;
    world.beforeEnd = () => Promise.reject(error);
    await world.tick();
    expect(world.verdicts()).toEqual([[RUN, COMMIT, null]]);
    expect(await world.logs.read(RUN, COMMIT)).toBeNull();
    expect(world.podman.all.size).toBe(0);
  },
);

it('a whole check goes through the real executor', async () => {
  withoutOwnGitSettings();
  const podman = podmanOnPath({ session: idOf(3), node: idOf(7), attempt: idOf(4) });
  const { world, commitOnBranch } = await worldWithGit({ isPodmanReal: true });
  const commit = commitOnBranch({ 'code.txt': 'x' });
  world.handOver(commit);
  await world.tick();
  expect(world.errors()).toEqual([]);
  expect(world.verdicts()).toEqual([[RUN, commit, 1]]);
  expect(await world.logs.read(RUN, commit)).toBe(`Checks of commit ${commit}\n{"listening": 3128}\nThe checks passed.\n`);
  const calls = podman.calls();
  expect(calls.some((call) => call.endsWith(`-- test-image /bin/sh -c exec 2>&1`))).toBe(true);
  for (const call of ['start -- agent', 'logs --follow -- agent', 'rm --ignore -- agent']) expect(calls).toContain(call);
});

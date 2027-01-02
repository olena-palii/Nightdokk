import { kill } from 'node:process';
import { expect, it, onTestFinished, vi } from 'vitest';
import { NodeUnavailableError } from '../core/errors.ts';
import { WatchedExecutors } from '../test/connections.ts';
import { EXECUTOR_PROGRAM } from '../test/executorProgram.ts';
import { pretendExecutor } from '../test/pretendExecutors.ts';
import { repository, withoutOwnGitSettings } from '../test/realExecutor.ts';
import { idOf } from '../test/samples.ts';
import { temporaryFolder } from '../test/storedSession.ts';
import { keepExecutor } from './keptExecutor.ts';
import { startExecutor, type StartedExecutor } from './startExecutor.ts';

const pauses = vi.hoisted(() => [] as number[]);
vi.mock(import('node:timers/promises'), async (original) => {
  const real = await original();
  const noted = async (milliseconds: number, value: unknown, options?: { signal?: AbortSignal }) => {
    pauses.push(milliseconds);
    await real.setImmediate();
    options?.signal?.throwIfAborted();
    return value;
  };
  return { ...real, setTimeout: noted as typeof real.setTimeout };
});

const NODE = EXECUTOR_PROGRAM.node;
const PROJECT = { id: idOf(5), folder: '/owner', worktrees: null };
const newLog = () => ({ info: vi.fn(), warning: vi.fn(), error: vi.fn() });

function keeping(start: (signal: AbortSignal) => Promise<StartedExecutor>, folders = () => [PROJECT]) {
  pauses.length = 0;
  const [executors, log, stop] = [new WatchedExecutors(() => true), newLog(), new AbortController()];
  const kept = keepExecutor({ id: NODE, start, folders, executors, log }, stop.signal);
  onTestFinished(async () => {
    stop.abort();
    await kept;
  });
  return { ...executors.of(NODE), executors, log, stop, kept };
}

it('starts a real executor again after it was killed, and names the folders again', { timeout: 60_000 }, async () => {
  withoutOwnGitSettings();
  const [data, folder] = [temporaryFolder(), repository()];
  const started: StartedExecutor[] = [];
  const { projects, executors, kept, stop, log } = keeping(
    async (signal) => {
      const executor = await startExecutor({ ...EXECUTOR_PROGRAM, data }, signal);
      started.push(executor);
      return executor;
    },
    () => [{ ...PROJECT, folder }],
  );
  await expect(projects.listWorktrees(PROJECT.id)).rejects.toBeInstanceOf(NodeUnavailableError);
  await executors.connected(1);
  expect(await projects.listWorktrees(PROJECT.id)).toHaveLength(1);
  const first = started[0]?.pid;
  if (first === undefined) throw new Error('The executor has no process');
  kill(first, 'SIGKILL');
  await executors.connected(2);
  expect(log.error).toHaveBeenCalledTimes(1);
  expect(await projects.listWorktrees(PROJECT.id)).toHaveLength(1);
  expect(started).toHaveLength(2);
  stop.abort();
  await kept;
  expect(
    started
      .map(
        ({ pid }) =>
          () =>
            kill(pid ?? 0, 0),
      )
      .map((look) => expect(look).toThrow('ESRCH')),
  ).toHaveLength(2);
});

it('waits longer after each start that fails, and from the beginning after one that was ready for a minute', async () => {
  const clock = vi.spyOn(performance, 'now');
  onTestFinished(() => clock.mockRestore());
  let now = 0;
  clock.mockImplementation(() => now);
  let starts = 0;
  const { stop, kept, executors } = keeping(() => {
    starts += 1;
    if (starts === 11) stop.abort();
    if (starts !== 7 && starts !== 9) {
      now += 60_000;
      return Promise.reject(new Error('No greeting'));
    }
    const executor = pretendExecutor(NODE);
    const readyFor = starts === 7 ? 59_999 : 60_000;
    void executors.connected(executors.count + 1).then(() => {
      now += readyFor;
      executor.end();
    });
    return Promise.resolve(executor);
  });
  await kept;
  const seconds = pauses.map((milliseconds) => milliseconds / 1000);
  expect(seconds.slice(0, 10)).toEqual([1, 5, 15, 30, 60, 60, 60, 60, 1, 5]);
});

it('goes on without the folder that the executor refuses', async () => {
  const executor = pretendExecutor(NODE);
  const tooLong = { ...PROJECT, id: idOf(6), folder: `/${'x'.repeat(9 * 1024 * 1024)}` };
  const { projects, executors, log } = keeping(
    () => Promise.resolve(executor),
    () => [tooLong, PROJECT],
  );
  await executors.connected(1);
  await projects.lookAt('/');
  expect([...executor.folders.keys()]).toEqual([PROJECT.id]);
  expect(log.error.mock.calls.map(([text]) => String(text))).toEqual([`The executor did not take the folder of project ${tooLong.id}`]);
});

it('lets go of an executor when the folders cannot be read, and tries again', async () => {
  const started: ReturnType<typeof pretendExecutor>[] = [];
  let reads = 0;
  const { projects, executors } = keeping(
    () => {
      const executor = pretendExecutor(NODE);
      started.push(executor);
      return Promise.resolve(executor);
    },
    () => {
      reads += 1;
      if (reads === 1) throw new Error('database is locked');
      return [PROJECT];
    },
  );
  await executors.connected(1);
  await projects.lookAt('/');
  expect(started).toHaveLength(2);
  await expect(started[0]?.connection.ended).resolves.toMatchObject({ kind: 'node_unavailable' });
});

it('a stop ends the wait for the greeting, and nothing starts after it', async () => {
  const given: AbortSignal[] = [];
  const begun = Promise.withResolvers<undefined>();
  const { stop, kept, log } = keeping((signal) => {
    given.push(signal);
    begun.resolve(undefined);
    return new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('stopped'))));
  });
  await begun.promise;
  stop.abort();
  await kept;
  expect(given).toHaveLength(1);
  expect(log.error).not.toHaveBeenCalled();
});

it('a stop in the moment of the start lets go of the executor', async () => {
  const executor = pretendExecutor(NODE);
  const { kept, stop } = keeping(() => {
    stop.abort();
    return Promise.resolve(executor);
  });
  await kept;
  await expect(executor.connection.ended).resolves.toBeDefined();
  expect(executor.asked).toEqual([]);
});

it('names a folder that is added or changed while it names the others, before anybody may ask', async () => {
  const answers = Promise.withResolvers<undefined>();
  const asked = Promise.withResolvers<undefined>();
  const executor = pretendExecutor(NODE, () => {
    asked.resolve(undefined);
    return answers.promise;
  });
  const stored = [PROJECT];
  const { projects, executors } = keeping(
    () => Promise.resolve(executor),
    () => stored,
  );
  await asked.promise;
  expect(executor.asked).toHaveLength(1);
  const added = { ...PROJECT, id: idOf(6) };
  stored.splice(0, 1, { ...PROJECT, folder: '/moved' }, added);
  await expect(projects.setFolder(added)).rejects.toBeInstanceOf(NodeUnavailableError);
  answers.resolve(undefined);
  await executors.connected(1);
  await projects.lookAt('/');
  expect(executor.asked.slice(0, 3)).toEqual(Array.from({ length: 3 }, () => 'project.set_folder'));
  expect([...executor.folders]).toEqual([
    [PROJECT.id, '/moved'],
    [added.id, '/owner'],
  ]);
});

it('does not hand out an executor that ended while it took the folders', async () => {
  const first = pretendExecutor(NODE, () => {
    first.end();
    return Promise.resolve();
  });
  const second = pretendExecutor(NODE);
  const left = [first, second];
  const { projects, executors, log } = keeping(() => Promise.resolve(left.shift() ?? second));
  await executors.connected(1);
  await projects.lookAt('/');
  expect(second.asked).toEqual(['project.set_folder', 'folder.look']);
  expect(log.error.mock.calls.map(([text]) => String(text))).toEqual([`The executor of node ${NODE} does not run`]);
});

it('a folder that is saved right after the last look reaches the executor by itself', async () => {
  const executor = pretendExecutor(NODE);
  const stored = [PROJECT];
  const added = { ...PROJECT, id: idOf(6) };
  const named = Promise.withResolvers<undefined>();
  let looks = 0;
  const { projects } = keeping(
    () => Promise.resolve(executor),
    () => {
      looks += 1;
      if (looks === 2) {
        queueMicrotask(() => {
          stored.push(added);
          projects.setFolder(added).then(() => named.resolve(undefined), named.reject);
        });
      }
      return [...stored];
    },
  );
  await named.promise;
  expect([...executor.folders.keys()]).toEqual([PROJECT.id, added.id]);
});

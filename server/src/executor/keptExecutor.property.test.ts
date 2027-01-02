import { setImmediate } from 'node:timers/promises';
import fc from 'fast-check';
import { expect, it, vi } from 'vitest';
import { NodeUnavailableError } from '../core/errors.ts';
import { WatchedExecutors } from '../test/connections.ts';
import { pretendExecutor } from '../test/pretendExecutors.ts';
import { PretendClock } from '../test/stories/pretendParts.ts';
import { idOf } from '../test/samples.ts';
import { keepExecutor } from './keptExecutor.ts';

vi.mock(import('node:timers/promises'), async (original) => {
  const real = await original();
  const soon = async (_: number, value: unknown, options?: { signal?: AbortSignal }) => {
    await real.setImmediate();
    options?.signal?.throwIfAborted();
    return value;
  };
  return { ...real, setTimeout: soon as typeof real.setTimeout };
});

const NODE = idOf(1);
const step = fc.oneof(
  { weight: 3, arbitrary: fc.record({ kind: fc.constant('save' as const), project: fc.integer({ min: 2, max: 4 }) }) },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant('end' as const) }) },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant('fail' as const) }) },
  { weight: 3, arbitrary: fc.record({ kind: fc.constant('wait' as const), turns: fc.integer({ min: 1, max: 4 }) }) },
);

it('an executor is connected only when it knows every folder, and misses no later one, in any order of saves, ends and failed starts', async () => {
  await fc.assert(
    fc.asyncProperty(fc.array(step, { maxLength: 25 }), fc.scheduler(), async (steps, scheduler) => {
      const executors = new WatchedExecutors(() => true);
      const original = executors.connect.bind(executors);
      const stored = new Map([[idOf(2), '/first']]);
      const knownAtConnect: [Map<string, string>, Map<string, string>][] = [];
      const started: ReturnType<typeof pretendExecutor>[] = [];
      const connect = vi.spyOn(executors, 'connect').mockImplementation((id, connection) => {
        knownAtConnect.push([new Map(started.at(-1)?.folders), new Map(stored)]);
        original(id, connection);
      });
      let failures = 0;
      const stop = new AbortController();
      const kept = keepExecutor(
        {
          id: NODE,
          executors,
          clock: new PretendClock(),
          log: { info: vi.fn(), warning: vi.fn(), error: vi.fn() },
          folders: () => [...stored].map(([id, folder]) => ({ id, folder, worktrees: null })),
          start: () => {
            if (failures > 0) {
              failures -= 1;
              return Promise.reject(new Error('No memory'));
            }
            const executor = pretendExecutor(NODE, () => scheduler.schedule(Promise.resolve()));
            started.push(executor);
            return Promise.resolve(executor);
          },
        },
        stop.signal,
      );
      const isReady = (): Promise<boolean> =>
        executors
          .of(NODE)
          .projects.lookAt('/')
          .then(
            () => true,
            () => false,
          );
      const saves: Promise<void>[] = [];
      let version = 0;
      let last = Promise.resolve();
      const run = async (): Promise<void> => {
        for (const each of steps) {
          if (each.kind === 'end') started.at(-1)?.end();
          else if (each.kind === 'fail') failures += 1;
          else if (each.kind === 'wait') for (let turn = 0; turn < each.turns; turn += 1) await setImmediate();
          else {
            last = last.then(async () => {
              version += 1;
              const change = { id: idOf(each.project), folder: `/${String(version)}`, worktrees: null };
              stored.set(change.id, change.folder);
              await executors
                .of(NODE)
                .projects.setFolder(change)
                .catch(() => undefined);
            });
            saves.push(last);
          }
        }
        await Promise.all(saves);
        for (let count = executors.count; !(await isReady()); count = executors.count) await executors.connected(count + 1);
      };
      await scheduler.waitFor(run());
      expect(started.at(-1)?.folders).toEqual(stored);
      expect(connect).toHaveBeenCalled();
      for (const [known, wanted] of knownAtConnect) expect(known).toEqual(wanted);
      stop.abort();
      await kept;
      await expect(executors.of(NODE).projects.lookAt('/')).rejects.toBeInstanceOf(NodeUnavailableError);
    }),
  );
});

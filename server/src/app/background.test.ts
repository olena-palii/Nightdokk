import { AsyncLocalStorage } from 'node:async_hooks';
import { expect, it, vi } from 'vitest';
import { StoppingError } from '../core/errors.ts';
import { Lock } from '../core/lock.ts';
import { guarded, repeat, spawnWith } from './background.ts';

const newLog = () => ({ info: vi.fn(), warning: vi.fn(), error: vi.fn() });

it('a job that fails is written down and does not end the others', async () => {
  const log = newLog();
  const broken = new Error('broken');
  expect(await guarded(log, () => Promise.reject(broken), 'The job failed')).toBe(false);
  expect(log.error.mock.calls).toEqual([['The job failed', broken]]);
  expect(await guarded(log, () => undefined, 'The job failed')).toBe(true);
  expect(log.error).toHaveBeenCalledTimes(1);
});

it('a job that may not start during the stop is no error', async () => {
  const log = newLog();
  const refused = () => {
    throw new StoppingError();
  };
  expect(await guarded(log, refused, 'The job failed')).toBe(false);
  expect(log.info.mock.calls).toEqual([['Skipped because Nightdokk is stopping: The job failed']]);
  expect(log.error).not.toHaveBeenCalled();
});

it('spawned work does not hold the locks of the one who started it', async () => {
  const log = newLog();
  const lock = new Lock('session');
  const done = Promise.withResolvers<string>();
  await lock.hold(() => spawnWith(log)(async () => done.resolve(await lock.hold(() => 'done')), 'The work failed'));
  expect(await done.promise).toBe('done');
  expect(log.error).not.toHaveBeenCalled();
});

it('spawned work starts after the one who started it goes on, in a new context', async () => {
  const storage = new AsyncLocalStorage<string>();
  const order: string[] = [];
  const done = Promise.withResolvers<undefined>();
  storage.run('outside', () => {
    spawnWith(newLog())(() => {
      order.push(`work ${storage.getStore() ?? 'nothing'}`);
      done.resolve(undefined);
      return Promise.resolve();
    }, 'The work failed');
    order.push('starter');
  });
  await done.promise;
  expect(order).toEqual(['starter', 'work nothing']);
});

it('a repeated look waits first, and ends with the stop', async () => {
  const stop = new AbortController();
  let looks = 0;
  await repeat(0, stop.signal, () => {
    looks += 1;
    if (looks === 3) stop.abort();
    return Promise.resolve();
  });
  expect(looks).toBe(3);
  await repeat(0, stop.signal, () => Promise.reject(new Error('looked after the stop')));
});

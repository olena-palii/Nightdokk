import { expect, it, vi } from 'vitest';
import { ServerStartGate } from '../app/startGate.ts';
import { endInOrder, type ServerEnds } from './endInOrder.ts';
import { StopRequest } from './stopRequest.ts';

const never = new Promise<never>(() => undefined);

function aStop(given: Partial<ServerEnds> = {}, waitMs = 30) {
  const order: string[] = [];
  const log = { info: vi.fn(), warning: vi.fn(), error: vi.fn() };
  const starts = new ServerStartGate();
  const stop = new StopRequest(starts, waitMs);
  const note = (name: string) => (): Promise<void> => {
    order.push(name);
    return Promise.resolve();
  };
  const ends: ServerEnds = {
    deadline: stop.deadline,
    starts,
    jobs: Promise.resolve(),
    log,
    endRequests: note('requests'),
    closeDatabase: () => void order.push('database'),
    endExecutor: note('executor'),
    ...given,
  };
  return { order, log, ends, stop, starts };
}

it('closes the database after all work and before the executor, so that a lost executor cannot be saved', async () => {
  const jobs = Promise.withResolvers<undefined>();
  const { order, ends, starts } = aStop({ jobs: jobs.promise }, 10_000);
  const ended = endInOrder(ends);
  await new Promise(setImmediate);
  expect(order).toEqual(['requests']);
  const letGo = starts.holdStop();
  jobs.resolve(undefined);
  await new Promise(setImmediate);
  expect(order).toEqual(['requests']);
  letGo();
  expect(await ended).toBe(true);
  expect(order).toEqual(['requests', 'database', 'executor']);
});

it.each([
  ['a start', { starts: { allStartsEnded: () => Promise.resolve(false) } }, 'Sessions were still being prepared'],
  ['a job', { jobs: never }, 'Background work was still running'],
])('leaves the database and the executor as they are if %s is still at work at the deadline', async (_, given, warning) => {
  const { order, ends, log } = aStop(given);
  expect(await endInOrder(ends)).toBe(false);
  expect(order).toEqual(['requests']);
  expect(log.warning.mock.calls.flat().join()).toContain(warning);
});

it('does not wait for ever for an executor that does not end', async () => {
  const { order, ends } = aStop({ endExecutor: () => never });
  expect(await endInOrder(ends, 10)).toBe(false);
  expect(order).toEqual(['requests', 'database']);
});

it('a stop wins over a restart in both orders, and the first one sets the deadline', () => {
  for (const isStopFirst of [true, false]) {
    const { stop, starts } = aStop();
    if (isStopFirst) stop.askToStop();
    stop.askToRestart();
    const { deadline } = stop;
    expect([stop.isRestart, stop.signal.aborted, starts.isStopping]).toEqual([!isStopFirst, true, true]);
    stop.askToStop();
    expect([stop.isRestart, stop.deadline]).toEqual([false, deadline]);
  }
});

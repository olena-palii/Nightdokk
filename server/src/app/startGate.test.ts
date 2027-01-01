import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { StoppingError } from '../core/errors.ts';
import { spawnWith } from './background.ts';
import { ServerStartGate } from './startGate.ts';

const nothing = (): undefined => undefined;

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it('the wait ends at the deadline of the first stop request', async () => {
  const gate = new ServerStartGate();
  const start = Promise.withResolvers<undefined>();
  const started = gate.starting(() => start.promise);
  const { deadline } = gate.stop(1000);
  expect(gate.stop(60_000)).toEqual({ deadline });
  let answer: boolean | null = null;
  const waiting = gate.allStartsEnded().then((ended) => (answer = ended));
  await vi.advanceTimersByTimeAsync(990);
  expect(answer).toBeNull();
  await vi.advanceTimersByTimeAsync(20);
  expect(await waiting).toBe(false);
  start.resolve(undefined);
  await started;
  expect(await gate.allStartsEnded()).toBe(true);
});

it('a wait whose deadline has passed says at once that a start still runs', async () => {
  const gate = new ServerStartGate();
  const start = Promise.withResolvers<undefined>();
  const started = gate.starting(() => start.promise);
  gate.stop(0);
  await vi.advanceTimersByTimeAsync(5000);
  const waiting = gate.allStartsEnded();
  await vi.advanceTimersByTimeAsync(1);
  expect(vi.getTimerCount()).toBe(0);
  expect(await waiting).toBe(false);
  start.resolve(undefined);
  await started;
});

it('a start already inside the gate may finish its session', async () => {
  const gate = new ServerStartGate();
  const inner = await gate.starting(() => {
    gate.stop(60_000);
    return gate.starting(() => 'finished');
  });
  expect(inner).toBe('finished');
  await expect(gate.starting(nothing)).rejects.toThrow(StoppingError);
});

it('the wait ends as soon as the last start has ended, also one that failed', async () => {
  const gate = new ServerStartGate();
  const [first, second] = [Promise.withResolvers<undefined>(), Promise.withResolvers<undefined>()];
  const starts = [gate.starting(() => first.promise), gate.starting(() => second.promise).catch(nothing)];
  gate.stop(60_000);
  const ended = gate.allStartsEnded();
  first.resolve(undefined);
  second.reject(new Error('broken'));
  await Promise.all(starts);
  expect(await ended).toBe(true);
  expect(vi.getTimerCount()).toBe(0);
});

it('work that a start leaves behind is not inside the gate', async () => {
  const gate = new ServerStartGate();
  const log = { info: vi.fn(), warning: vi.fn(), error: vi.fn() };
  const goOn = Promise.withResolvers<undefined>();
  let left: Promise<unknown> = Promise.resolve();
  await gate.starting(() => {
    left = goOn.promise.then(() => gate.starting(nothing));
    spawnWith(log)(() => gate.starting(nothing), 'The spawned start');
    gate.stop(60_000);
  });
  goOn.resolve(undefined);
  await expect(left).rejects.toThrow(StoppingError);
  expect(log.info.mock.calls).toEqual([['Skipped because Nightdokk is stopping: The spawned start']]);
});

it('a wait without a stop is a mistake', async () => {
  const gate = new ServerStartGate();
  expect(gate.isStopping).toBe(false);
  await expect(gate.allStartsEnded()).rejects.toThrow('Request the stop before waiting for it');
});

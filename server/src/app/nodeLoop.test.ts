import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { NodeLoop } from './nodeLoop.ts';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => void vi.useRealTimers());

it('says when it has looked for the first time', async () => {
  const stopping = new AbortController();
  const answered = Promise.withResolvers<undefined>();
  const loop = new NodeLoop({ nodeId: 'node', nodes: { look: () => answered.promise } });
  const said = vi.fn();
  void loop.firstLook.then(said);
  const running = loop.run(stopping.signal);
  await vi.advanceTimersByTimeAsync(0);
  expect(said).not.toHaveBeenCalled();
  answered.resolve(undefined);
  await loop.firstLook;
  stopping.abort();
  await running;
});

it.each([
  [5000, 5000],
  [60_000, 10_000],
])('a stop waits for a look that takes %i ms for %i ms', async (takes, waits) => {
  const stopping = new AbortController();
  const look = vi.fn(() => new Promise<void>((resolve) => setTimeout(resolve, takes)));
  const ended = vi.fn();
  const running = new NodeLoop({ nodeId: 'node', nodes: { look } }).run(stopping.signal).then(ended);
  await vi.advanceTimersByTimeAsync(0);
  expect(look).toHaveBeenCalledExactlyOnceWith('node');
  stopping.abort();
  await vi.advanceTimersByTimeAsync(waits - 1);
  expect(ended).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  await running;
});

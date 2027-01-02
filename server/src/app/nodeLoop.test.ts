import { expect, it, vi } from 'vitest';
import { NodeLoop } from './nodeLoop.ts';

it('leaves a look behind that hangs when Nightdokk stops', async () => {
  const stopping = new AbortController();
  const look = vi.fn(() => new Promise<void>(() => undefined));
  const running = new NodeLoop({ nodeId: 'node', nodes: { look } }).run(stopping.signal);
  await new Promise(setImmediate);
  expect(look).toHaveBeenCalledExactlyOnceWith('node');
  stopping.abort();
  await running;
});

it('says when it has looked for the first time', async () => {
  const stopping = new AbortController();
  const answered = Promise.withResolvers<undefined>();
  const loop = new NodeLoop({ nodeId: 'node', nodes: { look: () => answered.promise } });
  const said = vi.fn();
  void loop.firstLook.then(said);
  const running = loop.run(stopping.signal);
  await new Promise(setImmediate);
  expect(said).not.toHaveBeenCalled();
  answered.resolve(undefined);
  await loop.firstLook;
  stopping.abort();
  await running;
});

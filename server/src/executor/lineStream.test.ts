import { setImmediate } from 'node:timers/promises';
import { expect, it } from 'vitest';
import type { CallOptions } from './connection.ts';
import { linesOf } from './lineStream.ts';

function asked(signal?: AbortSignal) {
  const answer = Promise.withResolvers<undefined>();
  const given: Required<CallOptions>[] = [];
  const lines = linesOf((options) => {
    given.push(options);
    return answer.promise;
  }, signal);
  const options = (): Required<CallOptions> => {
    const [first] = given;
    if (first === undefined) throw new Error('Nothing was asked');
    return first;
  };
  return { lines, answer, given, options };
}

it('asks only when somebody reads', async () => {
  const { lines, given, answer } = asked();
  expect(given).toEqual([]);
  answer.resolve(undefined);
  await expect(lines.next()).resolves.toMatchObject({ done: true });
  expect(given).toHaveLength(1);
});

it('cancels the request when the reader stops early', async () => {
  const { lines, options, answer } = asked();
  const first = lines.next();
  options().onLine('one');
  options().onLine('two');
  await expect(first).resolves.toEqual({ done: false, value: 'one' });
  expect(options().signal.aborted).toBe(false);
  const left = lines.return();
  let hasLeft = false;
  void left.then(() => (hasLeft = true));
  await setImmediate();
  expect(options().signal.aborted).toBe(true);
  expect(hasLeft).toBe(false);
  answer.resolve(undefined);
  await left;
});

it.each(['while it waits for a line', 'between two lines'])('a cancel %s is never the end of the log', async (when) => {
  const stop = new AbortController();
  const { lines, options, answer } = asked(stop.signal);
  const first = lines.next();
  options().onLine('one');
  options().onLine('two');
  await first;
  if (when.startsWith('while')) await lines.next();
  const next = when.startsWith('while') ? lines.next() : null;
  stop.abort(new Error('The session was cancelled'));
  options().onLine('late');
  answer.resolve(undefined);
  await expect(next ?? lines.next()).rejects.toThrow('The session was cancelled');
  expect(options().signal.aborted).toBe(true);
});

it('asks nothing after an earlier cancel', async () => {
  const { lines, given } = asked(AbortSignal.abort(new Error('The session was cancelled')));
  await expect(lines.next()).rejects.toThrow('The session was cancelled');
  expect(given).toEqual([]);
});

it('asks for a pause when much waits, and lets go when little is left', async () => {
  const { lines, options } = asked();
  const first = lines.next();
  const long = 'x'.repeat(1024 * 1024);
  const rooms = Array.from({ length: 6 }, () => options().onLine(long));
  expect(rooms.map((room) => room instanceof Promise)).toEqual([false, false, false, true, true, true]);
  let isFree = false;
  void (rooms.at(-1) as Promise<void>).then(() => (isFree = true));
  await first;
  for (const expected of [false, false, false, true]) {
    await lines.next();
    await Promise.resolve();
    expect(isFree).toBe(expected);
  }
});

it('reports what fails after the reader has stopped', async () => {
  const { lines, options, answer } = asked();
  const first = lines.next();
  options().onLine('one');
  await first;
  const left = lines.return();
  answer.reject(new Error('The network was not removed'));
  await expect(left).rejects.toThrow('The network was not removed');
});

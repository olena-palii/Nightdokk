import { expect, it, onTestFinished, vi } from 'vitest';
import { later, type Time } from '../core/time.ts';
import { NOW } from '../test/samples.ts';
import { RepeatedLooks } from './repeatedLooks.ts';

const wait = vi.hoisted(() =>
  vi.fn((_milliseconds: number, _value: undefined, { signal }: { signal: AbortSignal }) => {
    signal.throwIfAborted();
    return Promise.resolve();
  }),
);
vi.mock('node:timers/promises', () => ({ setTimeout: wait }));

const noLog = () => ({ info: vi.fn(), warning: vi.fn(), error: vi.fn() });

function looksAt(listed: string[]) {
  const seen: string[] = [];
  const stop = new AbortController();
  let now: Time = NOW;
  const looked = {
    what: 'the letters',
    listed: () => listed,
    keyOf: (each: string) => each,
    isDue: (each: string) => each !== 'not due',
    look: (each: string) => {
      seen.push(each);
      if (each === 'failed' || each === 'soon') looks.tryAgainLater(each, now);
      if (each === 'soon') looks.tryAgainLater(each, now, 0);
      if (each === 'stop') stop.abort();
      return Promise.resolve();
    },
  };
  const looks: RepeatedLooks<string> = new RepeatedLooks(looked, { clock: { now: () => now }, log: noLog() });
  const tick = async (seconds: number): Promise<string[]> => {
    now = later(now, seconds * 1000);
    await looks.tick(stop.signal);
    return seen.splice(0);
  };
  return { listed, tick };
}

it('what failed is tried again after a minute, and the others go on', async () => {
  const { tick } = looksAt(['failed', 'a', 'not due']);
  expect(await tick(0)).toEqual(['failed', 'a']);
  expect(await tick(59)).toEqual(['a']);
  expect(await tick(1)).toEqual(['failed', 'a']);
});

it('what leaves the list and comes back is looked at again at once', async () => {
  const { listed, tick } = looksAt(['failed']);
  await tick(0);
  listed.pop();
  await tick(1);
  listed.push('failed');
  expect(await tick(1)).toEqual(['failed']);
});

it('a stop ends the look before the next one', async () => {
  const { tick } = looksAt(['a', 'stop', 'b']);
  expect(await tick(0)).toEqual(['a', 'stop']);
  expect(await tick(0)).toEqual([]);
});

it('the job looks every two seconds, also after a look that failed', async () => {
  const log = noLog();
  const broken = new Error('broken');
  const stop = new AbortController();
  const listed = vi
    .fn<() => string[]>()
    .mockImplementationOnce(() => {
      throw broken;
    })
    .mockImplementation(() => {
      stop.abort();
      return [];
    });
  const looked = { what: 'the letters', listed, keyOf: String, isDue: () => true, look: () => Promise.resolve() };
  await new RepeatedLooks(looked, { clock: { now: () => NOW }, log }).run(stop.signal);
  expect(listed).toHaveBeenCalledTimes(2);
  expect(wait.mock.calls.map(([milliseconds]) => milliseconds)).toEqual([2000, 2000, 2000]);
  expect(log.error.mock.calls).toEqual([['Nightdokk could not look at the letters', broken]]);
});

it('a wait of zero lets the next look come at once', async () => {
  const { tick } = looksAt(['soon']);
  expect(await tick(0)).toEqual(['soon']);
  expect(await tick(0)).toEqual(['soon']);
});

it('a stop waits 10 seconds for a look that does not end', async () => {
  const stop = new AbortController();
  const looking = Promise.withResolvers<undefined>();
  const look = (): Promise<void> => {
    looking.resolve(undefined);
    return new Promise(() => undefined);
  };
  const looked = { what: 'the letters', listed: () => ['a'], keyOf: String, look };
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  onTestFinished(() => void vi.useRealTimers());
  const ended = vi.fn();
  const running = new RepeatedLooks(looked, { clock: { now: () => NOW }, log: noLog() }).run(stop.signal).then(ended);
  await looking.promise;
  stop.abort();
  await vi.advanceTimersByTimeAsync(9999);
  expect(ended).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  await running;
});

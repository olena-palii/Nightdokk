import { setImmediate } from 'node:timers/promises';
import fc from 'fast-check';
import { expect, it, onTestFinished, vi } from 'vitest';
import { pretendExecutor } from '../test/pretendExecutors.ts';
import { idOf } from '../test/samples.ts';
import { PretendClock } from '../test/stories/pretendParts.ts';
import { endWhenSilent } from './silence.ts';

const seconds = fc.oneof(
  { weight: 4, arbitrary: fc.integer({ min: 0, max: 58 }) },
  { weight: 1, arbitrary: fc.integer({ min: 62, max: 90 }) },
);

const delay = fc.record({ seconds, isRefused: fc.boolean() });

interface Delay {
  seconds: number;
  isRefused: boolean;
}

function answeringAfter(delays: readonly Delay[]) {
  const clock = new PretendClock();
  const pings: number[] = [];
  const waiting: { at: number; answer: () => void }[] = [];
  const executor = pretendExecutor(idOf(1), async () => {
    const now = clock.awakeSeconds();
    const answered = Promise.withResolvers<undefined>();
    const { seconds: after, isRefused } = delays[pings.length] ?? { seconds: 0, isRefused: false };
    const answer = isRefused ? () => answered.reject(new Error('Refused')) : () => answered.resolve(undefined);
    waiting.push({ at: now + after, answer });
    pings.push(now);
    await answered.promise;
  });
  const second = async (isAsleep: boolean): Promise<void> => {
    if (!isAsleep) clock.pass(1);
    vi.advanceTimersByTime(1000);
    await setImmediate();
    for (const { at, answer } of waiting) if (at <= clock.awakeSeconds()) answer();
    await setImmediate();
    await setImmediate();
  };
  return { clock, pings, executor, second };
}

it('ends a connection only after 60 silent seconds awake, for any delays of the answers and any sleep', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  onTestFinished(() => void vi.useRealTimers());
  await fc.assert(
    fc.asyncProperty(
      fc.array(delay, { minLength: 1, maxLength: 6 }),
      fc.array(fc.boolean(), { minLength: 1, maxLength: 20 }),
      async (delays, sleeps) => {
        const { clock, pings, executor, second } = answeringAfter(delays);
        const { connection } = executor;
        const stop = endWhenSilent(connection, clock);
        for (let turn = 0; pings.length <= delays.length && connection.isOpen; turn += 1) {
          await second(sleeps[turn % (sleeps.length + 1)] ?? false);
        }
        const endedAt = connection.isOpen ? null : clock.awakeSeconds();
        if (connection.isOpen) stop();
        executor.end();
        const late = delays.findIndex((each) => each.seconds >= 60);
        expect(endedAt).toBe(late === -1 ? null : (pings[late] ?? 0) + 60);
        const pauses = pings.slice(1).map((ping, index) => ping - (pings[index] ?? 0) - (delays[index]?.seconds ?? 0));
        expect(pauses).toEqual(pauses.map(() => 10));
        expect(vi.getTimerCount()).toBe(0);
      },
    ),
  );
});

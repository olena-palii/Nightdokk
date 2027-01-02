import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SystemClock } from './systemClock.ts';

const SECOND = 1000;

beforeEach(() => void vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'performance'], now: Date.UTC(2026, 6, 1) }));
afterEach(() => void vi.useRealTimers());

function jumpBy(milliseconds: number): void {
  const before = performance.now();
  vi.spyOn(performance, 'now').mockImplementation(() => before + milliseconds);
  vi.setSystemTime(Date.now() + milliseconds);
}

it('the time is that of the computer', () => {
  const clock = new SystemClock();
  expect(clock.now()).toBe('2026-07-01T00:00:00.000Z');
  vi.advanceTimersByTime(1500);
  expect(clock.now()).toBe('2026-07-01T00:00:01.500Z');
});

it('the awake time goes on while nobody asks for it', () => {
  const clock = new SystemClock();
  const before = clock.awakeSeconds();
  vi.advanceTimersByTime(60 * SECOND);
  expect(clock.awakeSeconds() - before).toBe(60);
});

it.each([2, 15, 3600])('a sleep of the computer is not awake time: %i seconds', (seconds) => {
  const clock = new SystemClock();
  vi.advanceTimersByTime(10_250);
  const before = clock.awakeSeconds();
  jumpBy(seconds * SECOND);
  expect(clock.awakeSeconds() - before).toBeLessThan(seconds - 1);
});

it('a timer that is a little late loses no awake time', () => {
  const clock = new SystemClock();
  const before = clock.awakeSeconds();
  jumpBy(700);
  expect(clock.awakeSeconds() - before).toBeCloseTo(0.7);
});

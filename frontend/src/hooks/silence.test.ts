import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, NoAnswerError } from '@/api/client';
import { keepFresh } from './keepFresh';
import { noteAnswer, onSilence } from './silence';

const never = (signal: AbortSignal) =>
  new Promise<never>((_resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason as Error));
  });

function readWithoutAnswer() {
  const problems: unknown[] = [];
  const silences = vi.fn();
  const stopListening = onSilence(silences);
  const fresh = keepFresh({ read: never, everyMs: null, onData: () => undefined, onProblem: (problem) => problems.push(problem) });
  return {
    problems,
    silences,
    leave: () => {
      fresh.stop();
      stopListening();
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('a request without an answer', () => {
  it('is a problem of its own while Nightdokk answers', async () => {
    vi.spyOn(api, 'health').mockResolvedValue({ status: 'ok' } as Awaited<ReturnType<typeof api.health>>);
    const { problems, silences, leave } = readWithoutAnswer();
    await vi.advanceTimersByTimeAsync(8_000);
    expect(problems).toEqual([new Error('The answer took too long or was cut off')]);
    expect(silences).not.toHaveBeenCalled();
    leave();
  });

  it('is the silence of Nightdokk, which is told once it is known, also when the question hangs', async () => {
    vi.spyOn(api, 'health').mockImplementation(never);
    const { problems, silences, leave } = readWithoutAnswer();
    await vi.advanceTimersByTimeAsync(9_999);
    expect(problems).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(problems[0]).toBeInstanceOf(NoAnswerError);
    expect(silences).toHaveBeenCalled();
    leave();
  });

  it('is not reported after the reader has left', async () => {
    vi.spyOn(api, 'health').mockImplementation(never);
    const { problems, silences, leave } = readWithoutAnswer();
    const other = vi.fn();
    const stopListening = onSilence(other);
    await vi.advanceTimersByTimeAsync(9_000);
    leave();
    await vi.advanceTimersByTimeAsync(10_000);
    expect([problems, silences.mock.calls, other.mock.calls]).toEqual([[], [], []]);
    stopListening();
  });

  it('is no silence when Nightdokk answered someone else after the question', async () => {
    vi.spyOn(api, 'health').mockImplementation(never);
    const { problems, silences, leave } = readWithoutAnswer();
    await vi.advanceTimersByTimeAsync(9_000);
    noteAnswer();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(problems).toEqual([new Error('The answer took too long or was cut off')]);
    expect(silences).not.toHaveBeenCalled();
    leave();
  });
});

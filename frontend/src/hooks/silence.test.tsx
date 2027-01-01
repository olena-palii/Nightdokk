import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError, NoAnswerError } from '@/api/client';
import { keepFresh, readAllAgain } from './keepFresh';
import { announceAnswer, announceSilence, onConnection } from './silence';
import { useApiBackups } from './useApiBackups';
import { useApiConnection } from './useApiConnection';
import { useApiSetting } from './useApiSetting';

const never = (signal: AbortSignal) =>
  new Promise<never>((_resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason as Error));
  });

function readWithoutAnswer(everyMs: number | null = null) {
  const problems: string[] = [];
  const heard: boolean[] = [];
  const stopListening = onConnection((silent) => heard.push(silent));
  const fresh = keepFresh({
    read: never,
    everyMs,
    onData: () => undefined,
    onProblem: (problem) => problems.push((problem as Error).message),
  });
  return {
    problems,
    heard,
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

const SILENT = 'Nightdokk does not answer';
const late = 'The answer took too long or was cut off';
const healthy = { status: 'ok' } as Awaited<ReturnType<typeof api.health>>;

describe('a request without an answer', () => {
  it('is a problem of its own while Nightdokk answers', async () => {
    vi.spyOn(api, 'health').mockResolvedValue(healthy);
    const { problems, heard, leave } = readWithoutAnswer();
    await vi.advanceTimersByTimeAsync(8_000);
    expect(problems).toEqual([SILENT, late]);
    expect(heard).toEqual([false]);
    leave();
  });

  it('stays a problem of its own while the next request waits and fails too', async () => {
    vi.spyOn(api, 'health').mockResolvedValue(healthy);
    const { problems, leave } = readWithoutAnswer(5_000);
    await vi.advanceTimersByTimeAsync(16_000);
    expect(problems).toEqual([SILENT, late, late, late]);
    leave();
  });

  it('is reported at once, and is the silence of Nightdokk when that does not answer within 2 seconds', async () => {
    vi.spyOn(api, 'health').mockImplementation(never);
    const { problems, heard, leave } = readWithoutAnswer();
    await vi.advanceTimersByTimeAsync(8_000);
    expect(problems).toEqual([SILENT]);
    await vi.advanceTimersByTimeAsync(1_999);
    expect(heard).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(heard).toEqual([true]);
    expect(problems.at(-1)).toBe(SILENT);
    leave();
  });

  it('is not explained after the reader has left', async () => {
    vi.spyOn(api, 'health').mockImplementation(never);
    const { problems, leave } = readWithoutAnswer();
    const others = vi.fn();
    const stopListening = onConnection(others);
    await vi.advanceTimersByTimeAsync(9_000);
    leave();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(problems).toHaveLength(1);
    expect(others).not.toHaveBeenCalled();
    stopListening();
  });

  it('is no silence when Nightdokk answered someone else after the question', async () => {
    vi.spyOn(api, 'health').mockImplementation(never);
    const { problems, heard, leave } = readWithoutAnswer();
    await vi.advanceTimersByTimeAsync(9_000);
    announceAnswer();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(problems.at(-1)).toEqual(late);
    expect(heard).toEqual([false]);
    leave();
  });
});

describe('the connection', () => {
  it('is not lost when one of its own questions fails but the next one is answered', async () => {
    vi.spyOn(api, 'health').mockRejectedValueOnce(new NoAnswerError()).mockResolvedValue(healthy);
    const { result } = renderHook(() => useApiConnection());
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(result.current.silentSince).toBeNull();
  });

  it('is back with the first answer to anyone, while its own question still hangs', async () => {
    const health = vi.spyOn(api, 'health').mockRejectedValue(new NoAnswerError());
    const { result } = renderHook(() => useApiConnection());
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(result.current.silentSince).not.toBeNull();
    health.mockImplementation(never);
    await act(() => vi.advanceTimersByTimeAsync(2_000));
    health.mockResolvedValue(healthy);
    const { leave } = readWithoutAnswer();
    await act(() => vi.advanceTimersByTimeAsync(8_000));
    expect(result.current.silentSince).toBeNull();
    leave();
  });

  it.each([
    ['data', () => Promise.resolve('data')],
    ['an error', () => Promise.reject(new ApiError(503, 'It is busy'))],
  ])('is back when any other request is answered with %s', async (_, read) => {
    const health = vi.spyOn(api, 'health').mockRejectedValue(new NoAnswerError());
    const { result } = renderHook(() => useApiConnection());
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(result.current.silentSince).not.toBeNull();
    health.mockImplementation(never);
    const fresh = keepFresh({ read, everyMs: null, onData: () => undefined, onProblem: () => undefined });
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(result.current.silentSince).toBeNull();
    fresh.stop();
  });

  it('reads everything again also when the answer follows the silence at once', async () => {
    vi.spyOn(api, 'health').mockResolvedValue(healthy);
    renderHook(() => useApiConnection());
    const read = vi.fn(() => Promise.resolve('data'));
    const fresh = keepFresh({ read, everyMs: null, onData: () => undefined, onProblem: () => undefined });
    await act(() => vi.advanceTimersByTimeAsync(0));
    read.mockClear();
    await act(async () => {
      announceSilence();
      announceAnswer();
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(read).toHaveBeenCalledOnce();
    fresh.stop();
  });

  it('asks again after 2 seconds while it is lost, also when a question hangs', async () => {
    const health = vi.spyOn(api, 'health').mockRejectedValue(new NoAnswerError());
    const { result } = renderHook(() => useApiConnection());
    await act(() => vi.advanceTimersByTimeAsync(0));
    health.mockImplementationOnce(never).mockImplementationOnce(never).mockResolvedValue(healthy);
    await act(() => vi.advanceTimersByTimeAsync(4_100));
    expect(result.current.silentSince).toBeNull();
  });
});

it('a newer refusal is not replaced by the explanation of an older request', async () => {
  vi.spyOn(api, 'health').mockImplementation(never);
  const problems: string[] = [];
  const read = vi.fn(never).mockImplementationOnce(never).mockRejectedValue(new ApiError(503, 'It is busy'));
  const fresh = keepFresh({
    read,
    everyMs: 5_000,
    onData: () => undefined,
    onProblem: (problem) => problems.push((problem as Error).message),
  });
  await vi.advanceTimersByTimeAsync(11_000);
  expect(problems).toEqual([SILENT, 'It is busy']);
  fresh.stop();
});

it('the last backup settings are shown again when a problem of their own turns out to be a silence', async () => {
  const health = vi.spyOn(api, 'health').mockResolvedValue(healthy);
  const read = vi.spyOn(api, 'backupSettings').mockResolvedValue({ auto_backup: true, failure: null });
  const { result } = renderHook(() => useApiBackups());
  act(() => {
    result.current.watch();
  });
  await act(() => vi.advanceTimersByTimeAsync(0));
  read.mockRejectedValue(new NoAnswerError());
  await act(() => vi.advanceTimersByTimeAsync(30_000));
  expect(result.current.autoBackup).toEqual({ status: 'unavailable', reason: late });
  health.mockRejectedValue(new NoAnswerError());
  await act(() => vi.advanceTimersByTimeAsync(30_000));
  expect(result.current.autoBackup).toEqual({ status: 'ready', value: true });
});

it('the last setting is shown again when a problem of its own turns out to be a silence', async () => {
  const health = vi.spyOn(api, 'health').mockResolvedValue(healthy);
  const load = vi.fn(() => Promise.resolve('first'));
  const { result } = renderHook(() => useApiSetting(load));
  await act(() => vi.advanceTimersByTimeAsync(0));
  load.mockRejectedValue(new NoAnswerError());
  await act(async () => {
    readAllAgain();
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(result.current[0]).toEqual({ status: 'unavailable', reason: late });
  health.mockRejectedValue(new NoAnswerError());
  await act(async () => {
    readAllAgain();
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(result.current[0]).toEqual({ status: 'ready', value: 'first' });
});

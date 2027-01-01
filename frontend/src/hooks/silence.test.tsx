import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { announceAnswer, announceSilence, onConnection } from '@/api/answers';
import { api, ApiError, NoAnswerError } from '@/api/client';
import { keepFresh, readAllAgain } from './keepFresh';
import { useApiBackups } from './useApiBackups';
import { useApiConnection } from './useApiConnection';
import { useApiRemoteAccess } from './useApiRemoteAccess';
import { useApiRunIssues } from './useApiRunIssues';
import { useApiSessionFiles } from './useApiSessionFiles';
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
const healthy = () => {
  announceAnswer();
  return Promise.resolve({ status: 'ok' } as Awaited<ReturnType<typeof api.health>>);
};

describe('a request without an answer', () => {
  it('is a problem of its own while Nightdokk answers', async () => {
    vi.spyOn(api, 'health').mockImplementation(healthy);
    const { problems, heard, leave } = readWithoutAnswer();
    await vi.advanceTimersByTimeAsync(8_000);
    expect(problems).toEqual([SILENT, late]);
    expect(heard).toEqual([false]);
    leave();
  });

  it('stays a problem of its own while the next request waits and fails too', async () => {
    vi.spyOn(api, 'health').mockImplementation(healthy);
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
    vi.spyOn(api, 'health').mockRejectedValueOnce(new NoAnswerError()).mockImplementation(healthy);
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
    health.mockImplementation(healthy);
    const { leave } = readWithoutAnswer();
    await act(() => vi.advanceTimersByTimeAsync(8_000));
    expect(result.current.silentSince).toBeNull();
    leave();
  });

  it('does not read everything again and again when only its own question always fails', async () => {
    vi.spyOn(api, 'health').mockRejectedValue(new NoAnswerError());
    renderHook(() => useApiConnection());
    const read = vi.fn(() => {
      announceAnswer();
      return Promise.resolve('data');
    });
    const fresh = keepFresh({ read, everyMs: 5_000, onData: () => undefined, onProblem: () => undefined });
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    expect(read.mock.calls.length).toBeGreaterThan(5);
    expect(read.mock.calls.length).toBeLessThan(16);
    fresh.stop();
  });

  it('does not cut off a slow answer again and again when only its own question always fails', async () => {
    vi.spyOn(api, 'health').mockRejectedValue(new NoAnswerError());
    renderHook(() => useApiConnection());
    const poll = () => {
      announceAnswer();
      return Promise.resolve('data');
    };
    const ignore = () => undefined;
    const polled = keepFresh({ read: poll, everyMs: 2_000, onData: ignore, onProblem: ignore });
    const shown = vi.fn();
    const slowly = (signal: AbortSignal) =>
      new Promise<string>((resolve, reject) => {
        const timer = setTimeout(() => resolve('late'), 6_000);
        signal.addEventListener('abort', () => {
          clearTimeout(timer);
          reject(signal.reason as Error);
        });
      });
    const slow = keepFresh({ read: slowly, everyMs: null, onData: shown, onProblem: ignore });
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    expect(shown).toHaveBeenCalledWith('late');
    polled.stop();
    slow.stop();
  });

  it('reads everything again also when the answer follows the silence at once', async () => {
    vi.spyOn(api, 'health').mockImplementation(healthy);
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
    health.mockImplementationOnce(never).mockImplementationOnce(never).mockImplementation(healthy);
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
  const health = vi.spyOn(api, 'health').mockImplementation(healthy);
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
  const health = vi.spyOn(api, 'health').mockImplementation(healthy);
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

it('an older explanation does not replace the one of a newer request', async () => {
  vi.spyOn(api, 'health').mockImplementationOnce(never).mockRejectedValue(new NoAnswerError());
  const problems: string[] = [];
  const fresh = keepFresh({
    read: () => Promise.reject(new NoAnswerError()),
    everyMs: 1_000,
    onData: () => undefined,
    onProblem: (problem) => problems.push((problem as Error).message),
  });
  await vi.advanceTimersByTimeAsync(500);
  announceAnswer();
  await vi.advanceTimersByTimeAsync(2_000);
  expect(new Set(problems)).toEqual(new Set([SILENT]));
  fresh.stop();
});

it('a recovery that waits behind a slow one adds no second rhythm of reads, and none after the reader has left', async () => {
  const read = vi.fn(() => new Promise<string>((resolve) => setTimeout(() => resolve('data'), 6_000)));
  const fresh = keepFresh({ read, everyMs: 10_000, onData: () => undefined, onProblem: () => undefined });
  readAllAgain();
  await vi.advanceTimersByTimeAsync(5_000);
  readAllAgain();
  await vi.advanceTimersByTimeAsync(1_000);
  read.mockClear();
  await vi.advanceTimersByTimeAsync(30_000);
  expect(read).toHaveBeenCalledTimes(3);
  fresh.stop();
  await vi.advanceTimersByTimeAsync(30_000);
  expect(read).toHaveBeenCalledTimes(3);
});

it('a setting that cannot be read after it was saved is read again until it can, and then no more', async () => {
  vi.spyOn(api, 'health').mockImplementation(healthy);
  const load = vi.fn(() => Promise.resolve('first'));
  const { result } = renderHook(() => useApiSetting(load));
  await act(() => vi.advanceTimersByTimeAsync(0));
  load.mockRejectedValueOnce(new ApiError(503, 'It is busy')).mockResolvedValue('saved');
  await act(async () => {
    result.current[1]('saved');
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(result.current[0]).toEqual({ status: 'unavailable', reason: 'It is busy' });
  await act(() => vi.advanceTimersByTimeAsync(5_000));
  expect(result.current[0]).toEqual({ status: 'ready', value: 'saved' });
  load.mockClear();
  await act(() => vi.advanceTimersByTimeAsync(30_000));
  expect(load).not.toHaveBeenCalled();
});

it('a recovery that waits behind a slow one is read also when a setting has its answer', async () => {
  vi.spyOn(api, 'health').mockImplementation(healthy);
  const load = vi.fn(() => Promise.resolve('first'));
  const { result } = renderHook(() => useApiSetting(load));
  await act(() => vi.advanceTimersByTimeAsync(0));
  load.mockImplementationOnce(() => new Promise((resolve) => setTimeout(() => resolve('first'), 6_000))).mockResolvedValue('changed');
  readAllAgain();
  await act(() => vi.advanceTimersByTimeAsync(4_000));
  readAllAgain();
  await act(() => vi.advanceTimersByTimeAsync(2_000));
  expect(result.current[0]).toEqual({ status: 'ready', value: 'changed' });
  load.mockClear();
  await act(() => vi.advanceTimersByTimeAsync(30_000));
  expect(load).not.toHaveBeenCalled();
});

describe('a part of the page that reads by itself', () => {
  const firstHealth = () => vi.spyOn(api, 'health').mockRejectedValue(new NoAnswerError());

  it('says nothing about the files of a session in a silence, and says its own problem', async () => {
    const health = firstHealth();
    const read = vi.spyOn(api, 'sessionFiles').mockRejectedValue(new NoAnswerError());
    const { result } = renderHook(() => useApiSessionFiles(true));
    const problem = vi.fn();
    const stop = result.current.watchPath('one', () => undefined, problem);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(read.mock.calls.length).toBeGreaterThan(1);
    expect(problem).not.toHaveBeenCalled();
    health.mockImplementation(healthy);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(problem).toHaveBeenCalledWith(new Error(late));
    stop();
  });

  it('keeps the issues of a run, or still loads them, in a silence', async () => {
    const health = firstHealth();
    const read = vi.spyOn(api, 'runIssues').mockRejectedValue(new NoAnswerError());
    const { result } = renderHook(() => useApiRunIssues('one'));
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(result.current.load).toEqual({ phase: 'loading' });
    read.mockResolvedValueOnce([]);
    await act(async () => {
      readAllAgain();
      await vi.advanceTimersByTimeAsync(0);
    });
    await act(async () => {
      readAllAgain();
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result.current.load).toEqual({ phase: 'found', issues: [], refreshError: null });
    health.mockImplementation(healthy);
    await act(async () => {
      readAllAgain();
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result.current.load).toEqual({ phase: 'found', issues: [], refreshError: late });
  });

  it('still loads remote access when it was never read before a silence', async () => {
    firstHealth();
    vi.spyOn(api, 'remoteAccess').mockRejectedValue(new NoAnswerError());
    const { result } = renderHook(() => useApiRemoteAccess());
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(result.current.status).toBe('loading');
  });
});

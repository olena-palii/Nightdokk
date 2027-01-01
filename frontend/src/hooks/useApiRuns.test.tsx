import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, api } from '@/api/client';
import { StartFailed } from '@/domain/startFailed';
import { useApiRuns } from './useApiRuns';

type Runs = Awaited<ReturnType<typeof api.runs>>;

const run = (id: string) => ({ id, kind: 'workflow', title: 'Fix it', state: 'running' }) as Runs[number];
const noAnswer = () => new Promise<never>(() => undefined);

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('useApiRuns', () => {
  it('shows the run it started before the list is read again', async () => {
    const runs = vi
      .spyOn(api, 'runs')
      .mockResolvedValueOnce([run('old')])
      .mockImplementation(noAnswer);
    const startRun = vi.spyOn(api, 'startRun').mockResolvedValue(run('new'));
    const { result } = renderHook(() => useApiRuns());
    await act(async () => {});
    await act(() => result.current.start('Fix it', ['a'], 'k1'));
    expect(startRun).toHaveBeenCalledWith('Fix it', ['a'], 'k1');
    expect(result.current.runs.map(({ id }) => id)).toEqual(['new', 'old']);
    expect(runs).toHaveBeenCalledTimes(2);
  });

  it('keeps the run it started when an older list arrives late', async () => {
    let answerLate: (runs: Runs) => void = () => undefined;
    const late = new Promise<Runs>((resolve) => {
      answerLate = resolve;
    });
    vi.spyOn(api, 'runs')
      .mockResolvedValueOnce([run('old')])
      .mockReturnValueOnce(late)
      .mockImplementation(noAnswer);
    vi.spyOn(api, 'startRun').mockResolvedValue(run('new'));
    const { result } = renderHook(() => useApiRuns());
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    await act(() => result.current.start('Fix it', [], 'k1'));
    answerLate([run('old')]);
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(result.current.runs.map(({ id }) => id)).toEqual(['new', 'old']);
  });

  it('shows the run it started before the list was ever read, without calling the list live', async () => {
    vi.spyOn(api, 'runs').mockImplementationOnce(noAnswer).mockRejectedValue(new Error('offline'));
    vi.spyOn(api, 'startRun').mockResolvedValueOnce(run('first')).mockResolvedValueOnce(run('second'));
    const { result } = renderHook(() => useApiRuns());
    const starting = result.current.start('Fix it', [], 'k1');
    vi.mocked(api.runs).mockImplementationOnce(noAnswer);
    await act(() => starting);
    expect(result.current).toMatchObject({ connection: 'loading', runs: [{ id: 'first' }] });
    await act(() => result.current.start('Fix it', [], 'k1'));
    expect(result.current).toMatchObject({ connection: 'offline', runs: [{ id: 'second' }, { id: 'first' }] });
  });

  it('keeps the runs while there is no connection and goes live again', async () => {
    vi.spyOn(api, 'runs')
      .mockResolvedValueOnce([run('old')])
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue([run('next')]);
    const { result } = renderHook(() => useApiRuns());
    expect(result.current.connection).toBe('loading');
    await act(async () => {});
    expect(result.current.connection).toBe('live');
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    expect(result.current).toMatchObject({ connection: 'offline', runs: [{ id: 'old' }] });
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    expect(result.current).toMatchObject({ connection: 'live', runs: [{ id: 'next' }] });
  });
});

describe('a start that fails', () => {
  it.each([
    ['its run exists and failed', () => Promise.resolve({ ...run('k1'), state: 'failed' as const }), true],
    ['its run is still going', () => Promise.resolve({ ...run('k1'), state: 'running' as const }), false],
    ['Nightdokk cannot say', () => Promise.reject(new TypeError('Failed to fetch')), false],
  ])('counts as failed only when %s', async (_, saved, failed) => {
    vi.spyOn(api, 'runs').mockImplementation(noAnswer);
    vi.spyOn(api, 'startRun').mockRejectedValue(new ApiError(503, 'Podman does not answer'));
    vi.spyOn(api, 'run').mockImplementation(saved);
    const { result } = renderHook(() => useApiRuns());

    const problem: unknown = await result.current.start('Fix it', [], 'k1').catch((error: unknown) => error);

    expect(problem instanceof StartFailed).toBe(failed);
    expect(problem).toHaveProperty('message', 'Podman does not answer');
  });
});

import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError } from '@/api/client';
import { useApiRunDetails } from './useApiRunDetails';

type Run = Awaited<ReturnType<typeof api.run>>;

const run = (id: string, finished_at: string | null = null) => ({ id, kind: 'workflow', steps: [], finished_at }) as unknown as Run;

function lateAnswer() {
  let answer: (run: Run) => void = () => undefined;
  const promise = new Promise<Run>((resolve) => {
    answer = resolve;
  });
  return { promise, answer };
}

const openRun = (runId: string | null) => renderHook((id: string | null) => useApiRunDetails(id), { initialProps: runId });
const seconds = (count: number) => act(() => vi.advanceTimersByTimeAsync(count * 1_000));

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('useApiRunDetails', () => {
  it('reads the run every five seconds until it is finished', async () => {
    const read = vi.spyOn(api, 'run').mockResolvedValueOnce(run('a')).mockResolvedValue(run('a', '2026-01-01T10:00:00Z'));
    openRun('a');
    await seconds(4);
    expect(read).toHaveBeenCalledTimes(1);
    await seconds(1);
    expect(read).toHaveBeenCalledTimes(2);
    await seconds(20);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('reads the run again after an approval, also a refused one, and drops the older answer', async () => {
    const late = lateAnswer();
    const read = vi.spyOn(api, 'run').mockReturnValueOnce(late.promise).mockResolvedValue(run('a', '2026-01-01T10:00:00Z'));
    vi.spyOn(api, 'approve').mockRejectedValue(new Error('refused'));
    const { result } = openRun('a');
    await act(() => expect(result.current.approve('a', 'step')).rejects.toThrow('refused'));
    late.answer(run('a'));
    await seconds(0);
    expect(read).toHaveBeenCalledTimes(2);
    expect(result.current.load).toMatchObject({ phase: 'found', run: { finished_at: '2026-01-01T10:00:00Z' } });
  });

  it('keeps the run on the screen while there is no connection', async () => {
    vi.spyOn(api, 'run').mockResolvedValueOnce(run('a')).mockRejectedValueOnce(new Error('down')).mockResolvedValue(run('a'));
    const { result } = openRun('a');
    await seconds(0);
    expect(result.current.load).toMatchObject({ phase: 'found', offline: false });
    await seconds(5);
    expect(result.current.load).toMatchObject({ phase: 'found', offline: true });
    await seconds(5);
    expect(result.current.load).toMatchObject({ phase: 'found', offline: false });
  });

  it('says that a run is missing, or why it could not be loaded', async () => {
    vi.spyOn(api, 'run').mockRejectedValueOnce(new ApiError(404, 'Run not found')).mockRejectedValue(new Error('down'));
    const { result } = openRun('a');
    await seconds(0);
    expect(result.current.load).toEqual({ phase: 'missing' });
    await seconds(5);
    expect(result.current.load).toEqual({ phase: 'failed', message: 'down' });
  });

  it('never shows one run under the address of another', async () => {
    const late = lateAnswer();
    vi.spyOn(api, 'run').mockImplementation((id) => (id === 'b' ? late.promise : Promise.resolve(run(id))));
    const { result, rerender } = openRun('a');
    await seconds(0);
    rerender('b');
    expect(result.current.load).toEqual({ phase: 'loading' });
    rerender('a');
    late.answer(run('b'));
    await seconds(0);
    expect(result.current.load).toMatchObject({ phase: 'found', run: { id: 'a' } });
  });

  it('does not show the run you came from when the next one cannot be loaded', async () => {
    vi.spyOn(api, 'run').mockImplementation((id) => (id === 'b' ? Promise.reject(new Error('down')) : Promise.resolve(run(id))));
    const { result, rerender } = openRun('a');
    await seconds(0);
    expect(result.current.load).toMatchObject({ phase: 'found', run: { id: 'a' } });
    rerender('b');
    await seconds(0);
    expect(result.current.load).toEqual({ phase: 'failed', message: 'down' });
  });

  it('shows the last data at once when you come back to the same run', async () => {
    const read = vi.spyOn(api, 'run').mockResolvedValue(run('a'));
    const { result, rerender } = openRun('a');
    await seconds(0);
    rerender(null);
    await seconds(20);
    expect(read).toHaveBeenCalledTimes(1);
    rerender('a');
    expect(result.current.load).toMatchObject({ phase: 'found', run: { id: 'a' } });
  });
});

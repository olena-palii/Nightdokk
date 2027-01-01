import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/api/client';
import { useApiRemoteAccess } from './useApiRemoteAccess';

type Saved = Awaited<ReturnType<typeof api.remoteAccess>>;

const OFF: Saved = { enabled: false, available: false, problem: null, unused_link: null, on_this_computer: true, devices: [] };
const ON: Saved = { ...OFF, enabled: true, available: true };
const noAnswer = () => new Promise<never>(() => undefined);

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('useApiRemoteAccess', () => {
  it('does not ask again while an answer is on its way, so an older answer cannot replace a newer one', async () => {
    let answerLate: (saved: Saved) => void = () => undefined;
    const late = new Promise<Saved>((resolve) => {
      answerLate = resolve;
    });
    const load = vi.spyOn(api, 'remoteAccess').mockReturnValueOnce(late).mockResolvedValue(ON);
    const { result } = renderHook(() => useApiRemoteAccess());
    await act(() => vi.advanceTimersByTimeAsync(7_000));
    expect(load).toHaveBeenCalledTimes(1);
    answerLate(OFF);
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(load).toHaveBeenCalledTimes(2);
    expect(result.current).toMatchObject({ status: 'ready', enabled: true });
  });

  it('shows a change at once and ignores the answer to an older question', async () => {
    let answerLate: (saved: Saved) => void = () => undefined;
    const late = new Promise<Saved>((resolve) => {
      answerLate = resolve;
    });
    vi.spyOn(api, 'remoteAccess').mockResolvedValueOnce(OFF).mockReturnValueOnce(late).mockImplementation(noAnswer);
    vi.spyOn(api, 'changeRemoteAccess').mockResolvedValue(ON);
    const { result } = renderHook(() => useApiRemoteAccess());
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    expect(result.current.enabled).toBe(false);
    await act(() => result.current.setEnabled(true));
    answerLate(OFF);
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(result.current.enabled).toBe(true);
  });

  it('is unavailable when Nightdokk does not answer for eight seconds and then not when asked, and ready again after an answer', async () => {
    vi.spyOn(api, 'health').mockImplementation(noAnswer);
    vi.spyOn(api, 'remoteAccess').mockImplementationOnce(noAnswer).mockImplementationOnce(noAnswer).mockResolvedValue(ON);
    const { result } = renderHook(() => useApiRemoteAccess());
    await act(() => vi.advanceTimersByTimeAsync(9_999));
    expect(result.current.status).toBe('loading');
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(result.current.status).toBe('unavailable');
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(result.current).toMatchObject({ status: 'ready', enabled: true });
  });
});

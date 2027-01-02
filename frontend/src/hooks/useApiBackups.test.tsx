import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/api/client';
import { useApiBackups } from './useApiBackups';

const seconds = (count: number) => act(() => vi.advanceTimersByTimeAsync(count * 1_000));

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('the backup settings', () => {
  it('are read once when the page opens, so no older answer can arrive after a newer one', async () => {
    const read = vi.spyOn(api, 'backupSettings').mockResolvedValue({ auto_backup: true, failure: null });
    const { result } = renderHook(() => useApiBackups());
    act(() => {
      result.current.watch();
    });
    await seconds(0);
    expect(read).toHaveBeenCalledTimes(1);
    expect(result.current.autoBackup).toEqual({ status: 'ready', value: true });
  });

  it('are not shown as current after a later read fails', async () => {
    const read = vi.spyOn(api, 'backupSettings').mockResolvedValue({ auto_backup: true, failure: null });
    const { result } = renderHook(() => useApiBackups());
    act(() => {
      result.current.watch();
    });
    await seconds(0);
    read.mockRejectedValue(new Error('offline'));
    await seconds(30);
    expect(result.current.autoBackup).toEqual({ status: 'unavailable', reason: 'offline' });
  });

  it('are not shown from the visit before while a new read runs', async () => {
    const read = vi.spyOn(api, 'backupSettings').mockResolvedValue({ auto_backup: true, failure: null });
    const { result } = renderHook(() => useApiBackups());
    let leave: () => void = () => undefined;
    act(() => {
      leave = result.current.watch();
    });
    await seconds(0);
    act(() => leave());
    read.mockReturnValue(new Promise(() => undefined));
    act(() => {
      result.current.watch();
    });
    expect(result.current.autoBackup).toEqual({ status: 'loading' });
  });

  it('cancel a request that gets no answer before they ask again', async () => {
    const signals: AbortSignal[] = [];
    vi.spyOn(api, 'backupSettings').mockImplementation((signal) => {
      signals.push(signal);
      return new Promise(() => undefined);
    });
    const { result } = renderHook(() => useApiBackups());
    let leave: () => void = () => undefined;
    act(() => {
      leave = result.current.watch();
    });
    await seconds(30);
    expect(signals.map((signal) => signal.aborted)).toEqual([true, false]);
    act(() => leave());
    expect(signals.every((signal) => signal.aborted)).toBe(true);
  });

  it('say why they could not be read', async () => {
    vi.spyOn(api, 'backupSettings').mockRejectedValue(new Error('offline'));
    const { result } = renderHook(() => useApiBackups());
    act(() => {
      result.current.watch();
    });
    await seconds(0);
    expect(result.current.autoBackup).toEqual({ status: 'unavailable', reason: 'offline' });
  });
});

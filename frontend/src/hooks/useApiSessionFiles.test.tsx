import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api } from '@/api/client';
import { useApiSessionFiles } from './useApiSessionFiles';

const seconds = (count: number) => vi.advanceTimersByTimeAsync(count * 1_000);

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('notices a folder that appears and is deleted, and asks no more when nobody looks', async () => {
  const read = vi.spyOn(api, 'sessionFiles').mockResolvedValue({ path: null });
  const onPath = vi.fn();
  const { result, rerender } = renderHook(({ shown }) => useApiSessionFiles(shown), { initialProps: { shown: true } });
  const stop = result.current.watchPath('a', onPath, vi.fn());
  await seconds(0);
  expect(onPath).toHaveBeenLastCalledWith(null);
  read.mockResolvedValue({ path: '/data/a' });
  await seconds(10);
  expect(onPath).toHaveBeenLastCalledWith('/data/a');
  read.mockResolvedValue({ path: null });
  await seconds(10);
  expect(onPath).toHaveBeenLastCalledWith(null);
  stop();
  rerender({ shown: false });
  result.current.watchPath('a', onPath, vi.fn());
  await seconds(60);
  expect(read).toHaveBeenCalledTimes(3);
});

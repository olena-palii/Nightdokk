import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/api/client';
import { useApiRuns } from './useApiRuns';

afterEach(() => vi.restoreAllMocks());

describe('useApiRuns', () => {
  it('adds the run it started to the list without another request', async () => {
    const runs = vi.spyOn(api, 'runs').mockResolvedValue([]);
    const started = { id: 'new', kind: 'workflow', title: 'Fix it', state: 'running' } as Awaited<ReturnType<typeof api.startRun>>;
    const startRun = vi.spyOn(api, 'startRun').mockResolvedValue(started);
    const { result } = renderHook(() => useApiRuns());
    await act(async () => {});
    await act(async () => {
      await result.current.start('Fix it', ['a']);
    });
    expect(startRun).toHaveBeenCalledWith('Fix it', ['a']);
    expect(result.current.runs.map((run) => run.id)).toEqual(['new']);
    expect(runs).toHaveBeenCalledTimes(1);
  });
});

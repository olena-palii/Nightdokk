import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/api/client';
import { useApiRunResources } from './useApiRunResources';

type Resources = Awaited<ReturnType<typeof api.runResources>>;

const GB = 1024 ** 3;
const ceiling = { cpus: 2, memory_bytes: 4 * GB };
const load = (cpu: number, memory_bytes: number) => ({ cpu, memory_bytes });

const answers = (resources: Resources) => vi.spyOn(api, 'runResources').mockResolvedValue(resources);
const seconds = (count: number) => act(() => vi.advanceTimersByTimeAsync(count * 1_000));
const open = () => renderHook(() => useApiRunResources('r1'));

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('the load of an opened run', () => {
  it('is read in GB, with what was not measured left out', async () => {
    answers({
      ceiling,
      sessions: [
        { session_id: 's1', current: null, peak: { cpu: null, memory_bytes: 3 * GB } },
        { session_id: 's2', current: load(0.5, GB), peak: load(0.5, GB) },
      ],
    });
    const { result } = open();
    await seconds(0);
    expect(result.current.load).toEqual({
      ceiling: { cpu: 2, memoryGb: 4 },
      current: { stepId: 's2', cpu: 0.5, memoryGb: 1 },
      peak: { cpu: { value: 0.5, stepId: 's2' }, memoryGb: { value: 3, stepId: 's1' } },
    });
  });

  it('is absent where the backend has no containers to measure', async () => {
    const read = answers({ ceiling: null, sessions: [] });
    const { result } = open();
    await seconds(0);
    expect(read).toHaveBeenCalled();
    expect(result.current.load).toBeNull();
  });

  it('keeps the peak and drops the current load when a read fails', async () => {
    answers({ ceiling, sessions: [{ session_id: 's1', current: load(1, GB), peak: load(1, GB) }] });
    const { result } = open();
    await seconds(0);
    expect(result.current.load?.current).not.toBeNull();
    vi.mocked(api.runResources).mockRejectedValue(new Error('offline'));
    await seconds(10);
    expect(result.current.load?.current).toBeNull();
    expect(result.current.load?.peak.memoryGb.value).toBe(1);
  });
});

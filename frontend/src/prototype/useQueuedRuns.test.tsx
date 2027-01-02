import { act, renderHook } from '@testing-library/react';
import { useState } from 'react';
import { expect, it } from 'vitest';
import { INITIAL_PROFILES, DOUBLE_REVIEW } from '@/mocks/profiles';
import { INITIAL_RUNS } from '@/mocks/mockData';
import type { Run } from '@/domain/types';
import type { RunsStore } from '@/store/runs';
import { useQueuedRuns } from './useQueuedRuns';

it('pauses work that another company took over from one that is switched off', () => {
  const seed = INITIAL_RUNS.find(({ id }) => id === 'run-127');
  if (!seed) throw new Error('Missing run run-127');
  const waiting: Run = { ...seed, model: 'claude-opus', steps: [], profile: DOUBLE_REVIEW, stage: 'work' };
  const { result } = renderHook(() => {
    const [runs, setRuns] = useState<Run[]>([waiting]);
    const store = {
      runs,
      pauseRun: (id: string) =>
        setRuns((previous) =>
          previous.map((run) => (run.id === id && run.status.state === 'running' ? { ...run, status: { state: 'paused_user' } } : run)),
        ),
    } as RunsStore;
    return useQueuedRuns(store, [], {
      load: { runsAtOnce: 6, freeMemoryGb: 8 },
      accounts: [
        { provider: 'claude', plan: 'Max', on: false, signedIn: true },
        { provider: 'antigravity', plan: 'Pro', on: true, signedIn: true },
      ],
      limits: [],
      profiles: INITIAL_PROFILES,
      setRuns,
    });
  });
  expect(result.current.runs[0]?.status.state).toBe('running');
  act(() => result.current.pauseRun('run-127'));
  expect(result.current.runs[0]?.status.state).toBe('paused_user');
});

import { useMemo, useState } from 'react';
import { DEFAULT_RUN_LIMITS } from '@/domain/limits';
import { DEFAULT_RUNS_AT_ONCE } from '@/domain/queue';
import type { ProviderLimit, RunLimits } from '@/domain/types';
import { INITIAL_LIMITS } from '@/mocks/mockData';
import { FREE_MEMORY_GB } from '@/mocks/serverLoad';
import type { LimitsStore } from '@/store/limits';

export function useMockLimits() {
  const [limits] = useState<ProviderLimit[]>(INITIAL_LIMITS);
  const [runLimits, setRunLimits] = useState<RunLimits>(DEFAULT_RUN_LIMITS);
  const [runsAtOnce, setRunsAtOnce] = useState(DEFAULT_RUNS_AT_ONCE);
  const store = useMemo<LimitsStore>(
    () => ({ limits, runLimits, setRunLimits, runsAtOnce, setRunsAtOnce, freeMemoryGb: FREE_MEMORY_GB }),
    [limits, runLimits, runsAtOnce],
  );
  return { store };
}

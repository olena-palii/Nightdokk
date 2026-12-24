import { useMemo, useState } from 'react';
import { DEFAULT_RUN_LIMITS } from '@/domain/limits';
import type { ProviderLimit, RunLimits } from '@/domain/types';
import { INITIAL_LIMITS } from '@/mocks/mockData';
import type { LimitsStore } from '@/store/limits';

export function useMockLimits() {
  const [limits, setLimits] = useState<ProviderLimit[]>(INITIAL_LIMITS);
  const [runLimits, setRunLimits] = useState<RunLimits>(DEFAULT_RUN_LIMITS);
  const store = useMemo<LimitsStore>(() => ({ limits, runLimits, setRunLimits }), [limits, runLimits]);
  return { store, setLimits };
}

import { useMemo, useState } from 'react';
import { DEFAULT_RUN_LIMITS } from '@/domain/limits';
import { DEFAULT_RUNS_AT_ONCE } from '@/domain/queue';
import { limitsOfAccounts, type CompanyAccount } from '@/domain/companies';
import type { RunLimits } from '@/domain/types';
import { limitsAtAddress } from '@/mocks/companies';
import { INITIAL_LIMITS } from '@/mocks/mockData';
import { FREE_MEMORY_GB } from '@/mocks/serverLoad';
import type { LimitsStore } from '@/store/limits';

export function useMockLimits(accounts: readonly CompanyAccount[]) {
  const limits = useMemo(() => limitsOfAccounts(limitsAtAddress(window.location.search, INITIAL_LIMITS), accounts), [accounts]);
  const [runLimits, setRunLimits] = useState<RunLimits>(DEFAULT_RUN_LIMITS);
  const [runsAtOnce, setRunsAtOnce] = useState(DEFAULT_RUNS_AT_ONCE);
  const store = useMemo<LimitsStore>(
    () => ({ limits, runLimits, setRunLimits, runsAtOnce, setRunsAtOnce, freeMemoryGb: FREE_MEMORY_GB }),
    [limits, runLimits, runsAtOnce],
  );
  return { store };
}

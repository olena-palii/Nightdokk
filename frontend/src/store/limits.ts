import type { ProviderLimit, RunLimits } from '@/domain/types';
import { createSlice } from './createSlice';

export interface LimitsStore {
  limits: ProviderLimit[];
  runLimits: RunLimits;
  setRunLimits: (limits: RunLimits) => void;
  runsAtOnce: number;
  setRunsAtOnce: (runsAtOnce: number) => void;
  freeMemoryGb: number;
}

export const [useLimitsStore, provideLimits] = createSlice<LimitsStore>('limits');

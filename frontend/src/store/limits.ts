import type { ProviderLimit, RunLimits } from '@/domain/types';
import { createSlice } from './createSlice';

export interface LimitsStore {
  limits: ProviderLimit[];
  runLimits: RunLimits;
  setRunLimits: (limits: RunLimits) => void;
}

export const [useLimitsStore, provideLimits] = createSlice<LimitsStore>('limits');

import type { RunPlan } from '@/domain/runPlan';
import type { Run } from '@/domain/types';
import { createSlice } from './createSlice';

export interface RunPlansStore {
  planOf: (run: Run) => RunPlan | null;
}

export const [useRunPlansStore, provideRunPlans] = createSlice<RunPlansStore>('run plans');

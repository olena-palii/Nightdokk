import type { RunLoad } from '@/domain/runLoad';
import type { Run } from '@/domain/types';
import { createSlice } from './createSlice';

export interface RunLoadStore {
  loadOf: (run: Run) => RunLoad | null;
}

export const [useRunLoadStore, provideRunLoad] = createSlice<RunLoadStore>('run load');

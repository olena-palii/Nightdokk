import type { ExperimentRecord } from '@/domain/types';
import { createSlice } from './createSlice';

export interface ExperimentsStore {
  experiments: ExperimentRecord[];
  addExperiment: (input: Omit<ExperimentRecord, 'id'>) => string;
  updateExperiment: (id: string, input: Omit<ExperimentRecord, 'id'>) => void;
}

export const [useExperimentsStore, provideExperiments] = createSlice<ExperimentsStore>('experiments');

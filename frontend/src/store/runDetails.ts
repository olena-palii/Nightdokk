import type { RunDetail, RunStep } from '@/domain/runDetails';
import { createSlice } from './createSlice';

export type RunDetailsLoad =
  | { phase: 'loading' }
  | { phase: 'missing' }
  | { phase: 'failed'; message: string }
  | { phase: 'found'; run: RunDetail; steps: readonly RunStep[]; offline: boolean };

export interface RunDetailsStore {
  load: RunDetailsLoad;
  approve: (runId: string, sessionId: string) => Promise<void>;
  cancel: (runId: string) => Promise<void>;
  answer: (sessionId: string, question: number, text: string) => Promise<void>;
}

export const [useRunDetailsStore, provideRunDetails] = createSlice<RunDetailsStore>('run details');

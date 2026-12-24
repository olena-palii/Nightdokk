import type { Connection, ListedRun } from '@/domain/orchestratorRuns';
import { createSlice } from './createSlice';

export interface OrchestratorRunsStore {
  connection: Connection;
  runs: readonly ListedRun[];
  start: (task: string, tags: readonly string[]) => Promise<void>;
}

export const [useOrchestratorRunsStore, provideOrchestratorRuns] = createSlice<OrchestratorRunsStore>('orchestrator runs');

import type { Connection, ListedRun } from '@/domain/orchestratorRuns';
import { createSlice } from './createSlice';

export interface OrchestratorRunsStore {
  connection: Connection;
  answered: boolean;
  runs: readonly ListedRun[];
  readAgain: () => void;
  start: (task: string, tags: readonly string[], key: string) => Promise<string>;
}

export const [useOrchestratorRunsStore, provideOrchestratorRuns] = createSlice<OrchestratorRunsStore>('orchestrator runs');

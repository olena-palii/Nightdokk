import type { Connection, ListedRun } from '@/domain/orchestratorRuns';

export interface OrchestratorRunsStore {
  connection: Connection;
  runs: readonly ListedRun[];
  start: (task: string, tags: readonly string[]) => Promise<void>;
}

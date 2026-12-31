import { useCallback } from 'react';
import { api } from '@/api/client';
import type { OrchestratorRunsStore } from '@/store/orchestratorRuns';
import { useLiveData } from './useLiveData';

type Listed = OrchestratorRunsStore['runs'][number];
type ApiRun = Awaited<ReturnType<typeof api.runs>>[number];

const NO_RUNS: readonly Listed[] = [];

const workflows = (runs: readonly ApiRun[]) => runs.flatMap((run): Listed[] => (run.kind === 'workflow' ? [run] : []));
const loadRuns = async (signal: AbortSignal) => workflows(await api.runs(signal));

function connectionOf(answered: boolean, problem: unknown): OrchestratorRunsStore['connection'] {
  if (problem !== null) return 'offline';
  return answered ? 'live' : 'loading';
}

export function useApiRuns(): OrchestratorRunsStore {
  const { data, answered, problem, change, readAgain } = useLiveData(loadRuns);

  const start = useCallback(
    async (task: string, tags: readonly string[]) => {
      const run = await api.startRun(task, tags);
      const started = workflows([run]);
      change((runs) => [...started, ...(runs ?? NO_RUNS).filter(({ id }) => id !== run.id)]);
      return run.id;
    },
    [change],
  );

  return { connection: connectionOf(answered, problem), answered, runs: data ?? NO_RUNS, readAgain, start };
}

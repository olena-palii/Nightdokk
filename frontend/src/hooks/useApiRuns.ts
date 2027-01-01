import { useCallback } from 'react';
import { ApiError, api } from '@/api/client';
import type { OrchestratorRunsStore } from '@/store/orchestratorRuns';
import { connectionOf } from './connectionOf';
import { dropStartKey, startKey } from './startKey';
import { useLiveData } from './useLiveData';

type Listed = OrchestratorRunsStore['runs'][number];
type ApiRun = Awaited<ReturnType<typeof api.runs>>[number];

const NO_RUNS: readonly Listed[] = [];
const REFUSALS = new Set([409, 422, 503]);

async function startOnce(task: string, tags: readonly string[]) {
  const key = startKey(task);
  try {
    const run = await api.startRun(task, tags, key);
    dropStartKey(key);
    return run;
  } catch (error) {
    if (error instanceof ApiError && REFUSALS.has(error.status)) dropStartKey(key);
    throw error;
  }
}

const workflows = (runs: readonly ApiRun[]) => runs.flatMap((run): Listed[] => (run.kind === 'workflow' ? [run] : []));
const loadRuns = async (signal: AbortSignal) => workflows(await api.runs(signal));

export function useApiRuns(): OrchestratorRunsStore {
  const { data, answered, problem, change, readAgain } = useLiveData(loadRuns);

  const start = useCallback(
    async (task: string, tags: readonly string[]) => {
      const run = await startOnce(task, tags);
      const started = workflows([run]);
      change((runs) => [...started, ...(runs ?? NO_RUNS).filter(({ id }) => id !== run.id)]);
      return run.id;
    },
    [change],
  );

  return { connection: connectionOf(answered, problem), answered, runs: data ?? NO_RUNS, readAgain, start };
}

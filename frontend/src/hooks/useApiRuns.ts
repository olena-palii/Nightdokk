import { useCallback } from 'react';
import { api } from '@/api/client';
import { StartFailed } from '@/domain/startFailed';
import type { OrchestratorRunsStore } from '@/store/orchestratorRuns';
import { connectionOf } from './connectionOf';
import { useLiveData } from './useLiveData';

type Listed = OrchestratorRunsStore['runs'][number];
type ApiRun = Awaited<ReturnType<typeof api.runs>>[number];

const NO_RUNS: readonly Listed[] = [];
const CHECK_MS = 5_000;

const workflows = (runs: readonly ApiRun[]) => runs.flatMap((run): Listed[] => (run.kind === 'workflow' ? [run] : []));
const loadRuns = async (signal: AbortSignal) => workflows(await api.runs(signal));

async function hasFailed(runId: string) {
  try {
    return (await api.run(runId, AbortSignal.timeout(CHECK_MS))).state === 'failed';
  } catch {
    return false;
  }
}

async function startRun(task: string, tags: readonly string[], key: string) {
  try {
    return await api.startRun(task, tags, key);
  } catch (error) {
    if (await hasFailed(key)) throw new StartFailed(error instanceof Error ? error.message : String(error));
    throw error;
  }
}

export function useApiRuns(): OrchestratorRunsStore {
  const { data, answered, problem, change, readAgain } = useLiveData(loadRuns);

  const start = useCallback(
    async (task: string, tags: readonly string[], key: string) => {
      const run = await startRun(task, tags, key);
      const started = workflows([run]);
      change((runs) => [...started, ...(runs ?? NO_RUNS).filter(({ id }) => id !== run.id)]);
      return run.id;
    },
    [change],
  );

  return { connection: connectionOf(answered, problem), answered, runs: data ?? NO_RUNS, readAgain, start };
}

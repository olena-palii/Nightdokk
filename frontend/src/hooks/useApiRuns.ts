import { useCallback } from 'react';
import { api } from '@/api/client';
import type { OrchestratorRunsStore } from '@/store/orchestratorRuns';
import { useLiveData } from './useLiveData';

type Listed = OrchestratorRunsStore['runs'][number];
type ApiRun = Awaited<ReturnType<typeof api.runs>>[number];

const NO_RUNS: readonly Listed[] = [];

const workflows = (runs: readonly ApiRun[]) => runs.flatMap((run): Listed[] => (run.kind === 'workflow' ? [run] : []));
const loadRuns = async (signal: AbortSignal) => workflows(await api.runs(signal));

function connectionOf(data: unknown, problem: unknown): OrchestratorRunsStore['connection'] {
  if (problem !== null) return 'offline';
  return data === null ? 'loading' : 'live';
}

export function useApiRuns(): OrchestratorRunsStore {
  const { data, problem, change } = useLiveData(loadRuns);

  const start = useCallback(
    async (task: string, tags: readonly string[]) => {
      const started = workflows([await api.startRun(task, tags)]);
      change((runs) => [...started, ...runs.filter((run) => !started.some((added) => added.id === run.id))]);
    },
    [change],
  );

  return { connection: connectionOf(data, problem), runs: data ?? NO_RUNS, start };
}

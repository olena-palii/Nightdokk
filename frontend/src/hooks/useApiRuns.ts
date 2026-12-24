import { useCallback, useEffect, useState } from 'react';
import { api } from '@/api/client';
import type { OrchestratorRunsStore } from '@/store/orchestratorRuns';

const POLL_MS = 5000;

type Loaded = Pick<OrchestratorRunsStore, 'connection' | 'runs'>;
type Listed = Loaded['runs'][number];

type ApiRun = Awaited<ReturnType<typeof api.runs>>[number];

const workflows = (runs: readonly ApiRun[]) => runs.flatMap((run): Listed[] => (run.kind === 'workflow' ? [run] : []));

export function useApiRuns(): OrchestratorRunsStore {
  const [loaded, setLoaded] = useState<Loaded>({ connection: 'loading', runs: [] });

  useEffect(() => {
    let left = false;
    let pending = false;
    const load = () => {
      if (pending) return;
      pending = true;
      api
        .runs()
        .then(
          (runs) => {
            if (!left)
              setLoaded({
                connection: 'live',
                runs: workflows(runs),
              });
          },
          () => {
            if (!left) setLoaded((previous) => ({ ...previous, connection: 'offline' }));
          },
        )
        .finally(() => {
          pending = false;
        });
    };
    load();
    const timer = window.setInterval(load, POLL_MS);
    return () => {
      left = true;
      window.clearInterval(timer);
    };
  }, []);

  const start = useCallback(async (task: string, tags: readonly string[]) => {
    const started = workflows([await api.startRun(task, tags)]);
    setLoaded((previous) => ({
      ...previous,
      runs: [...started, ...previous.runs.filter((run) => !started.some((added) => added.id === run.id))],
    }));
  }, []);

  return { ...loaded, start };
}

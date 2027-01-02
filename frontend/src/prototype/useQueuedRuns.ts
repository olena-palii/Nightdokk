import { useMemo } from 'react';
import type { Setter } from './slices/setter';
import { withCompanyReasons, withDefaultModels, type Companies, type ModelRules } from '@/domain/companyRuns';
import { withQueueReasons, type ServerLoad } from '@/domain/queue';
import { runIdsOf } from '@/domain/tasks';
import { isTask } from '@/domain/tickets';
import type { Run, Ticket } from '@/domain/types';
import type { RunsStore } from '@/store/runs';

interface QueueSources extends Companies, ModelRules {
  load: ServerLoad;
  setRuns: Setter<Run[]>;
}

function pausingShown(store: RunsStore, shown: readonly Run[], setRuns: Setter<Run[]>) {
  return (runId: string) => {
    const run = shown.find(({ id }) => id === runId);
    if (run?.status.state === 'running') {
      const { model, modelVersion, steps, status, now } = run;
      setRuns((previous) => previous.map((item) => (item.id === runId ? { ...item, model, modelVersion, steps, status, now } : item)));
    }
    store.pauseRun(runId);
  };
}

export function useQueuedRuns(store: RunsStore, tickets: readonly Ticket[], sources: QueueSources): RunsStore {
  const { load, accounts, limits, models, waitMin, setRuns } = sources;
  const { runsAtOnce, freeMemoryGb } = load;
  return useMemo(() => {
    const nameOf = (id: string) => tickets.filter(isTask).find((task) => runIdsOf(task).includes(id))?.key ?? id;
    const chosen = withDefaultModels(store.runs, { models });
    const known = withCompanyReasons(chosen, { accounts, limits }, { models, waitMin });
    const runs = withQueueReasons(known, { runsAtOnce, freeMemoryGb }, ({ id }) => nameOf(id));
    return { ...store, runs, pauseRun: pausingShown(store, runs, setRuns) };
  }, [store, tickets, runsAtOnce, freeMemoryGb, accounts, limits, models, waitMin, setRuns]);
}

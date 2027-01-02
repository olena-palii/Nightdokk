import { useMemo } from 'react';
import type { Setter } from './slices/setter';
import { withCompanyReasons, type Companies } from '@/domain/companyRuns';
import { withQueueReasons, type ServerLoad } from '@/domain/queue';
import { runIdsOf } from '@/domain/tasks';
import { isTask } from '@/domain/tickets';
import type { Run, Ticket } from '@/domain/types';
import { mainVersion, type OrchestratorProfile } from '@/features/orchestrator-profiles/profiles';
import type { RunsStore } from '@/store/runs';

function fallbackIn(profiles: readonly OrchestratorProfile[]) {
  return (run: Run) => {
    const stage = profiles.find(({ name }) => name === run.profile)?.stages.find(({ id }) => id === run.stage);
    return stage && mainVersion(stage).steps[0]?.fallback?.model;
  };
}

interface QueueSources extends Companies {
  load: ServerLoad;
  profiles: readonly OrchestratorProfile[];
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
  const { load, accounts, limits, profiles, setRuns } = sources;
  const { runsAtOnce, freeMemoryGb } = load;
  return useMemo(() => {
    const nameOf = (id: string) => tickets.filter(isTask).find((task) => runIdsOf(task).includes(id))?.key ?? id;
    const known = withCompanyReasons(store.runs, { accounts, limits }, fallbackIn(profiles));
    const runs = withQueueReasons(known, { runsAtOnce, freeMemoryGb }, ({ id }) => nameOf(id));
    return { ...store, runs, pauseRun: pausingShown(store, runs, setRuns) };
  }, [store, tickets, runsAtOnce, freeMemoryGb, accounts, limits, profiles, setRuns]);
}

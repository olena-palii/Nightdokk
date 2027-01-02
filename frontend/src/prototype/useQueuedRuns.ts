import { useMemo } from 'react';
import type { CompanyAccount } from '@/domain/companies';
import { withCompanyReasons } from '@/domain/companyRuns';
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

interface QueueSources {
  load: ServerLoad;
  accounts: readonly CompanyAccount[];
  profiles: readonly OrchestratorProfile[];
}

export function useQueuedRuns(store: RunsStore, tickets: readonly Ticket[], { load, accounts, profiles }: QueueSources): RunsStore {
  const { runsAtOnce, freeMemoryGb } = load;
  return useMemo(() => {
    const nameOf = (id: string) => tickets.filter(isTask).find((task) => runIdsOf(task).includes(id))?.key ?? id;
    const known = withCompanyReasons(store.runs, accounts, fallbackIn(profiles));
    const runs = withQueueReasons(known, { runsAtOnce, freeMemoryGb }, ({ id }) => nameOf(id));
    return { ...store, runs };
  }, [store, tickets, runsAtOnce, freeMemoryGb, accounts, profiles]);
}

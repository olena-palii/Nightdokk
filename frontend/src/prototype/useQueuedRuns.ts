import { useMemo } from 'react';
import { withQueueReasons, type ServerLoad } from '@/domain/queue';
import { runIdsOf } from '@/domain/tasks';
import { isTask } from '@/domain/tickets';
import type { Ticket } from '@/domain/types';
import type { RunsStore } from '@/store/runs';

export function useQueuedRuns(store: RunsStore, tickets: readonly Ticket[], { runsAtOnce, freeMemoryGb }: ServerLoad): RunsStore {
  return useMemo(() => {
    const nameOf = (id: string) => tickets.filter(isTask).find((task) => runIdsOf(task).includes(id))?.key ?? id;
    const runs = withQueueReasons(store.runs, { runsAtOnce, freeMemoryGb }, ({ id }) => nameOf(id));
    return { ...store, runs };
  }, [store, tickets, runsAtOnce, freeMemoryGb]);
}

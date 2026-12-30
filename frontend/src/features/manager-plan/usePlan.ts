import { useMemo } from 'react';
import { managerState, type Manager, type ManagerState } from '@/domain/managers';
import { ticketsOfManager } from '@/domain/managerBoards';
import { taskRun } from '@/domain/tasks';
import { ticketSignal, type TicketSignal } from '@/domain/ticketSignal';
import type { Ticket } from '@/domain/types';
import { workPlan, type WorkPlan } from '@/domain/workPlan';
import { useTicketBook } from '@/features/ticket-book/useTicketBook';
import { useBoardsStore } from '@/store/boards';
import { useDesignsStore } from '@/store/designs';
import { useRunsStore } from '@/store/runs';

export interface Plan {
  work: WorkPlan;
  open: readonly (TicketSignal & { ticket: Ticket })[];
  isEmpty: boolean;
  state: ManagerState;
}

export function usePlanOf(): (manager: Manager) => Plan {
  const { tickets } = useBoardsStore();
  const { designs } = useDesignsStore();
  const { runs } = useRunsStore();
  const book = useTicketBook();
  return useMemo(() => {
    const runsById = new Map(runs.map((run) => [run.id, run]));
    return (manager) => {
      const work = workPlan(ticketsOfManager(manager, { designs, tickets }), book);
      const open = [...work.inProgress, ...work.canStart, ...work.next.flat(), ...work.stuck].map((ticket) => ({
        ticket,
        ...ticketSignal(book.columnOf(ticket), taskRun(ticket, runsById)),
      }));
      return { work, open, isEmpty: open.length + work.done.length === 0, state: managerState(open) };
    };
  }, [book, designs, runs, tickets]);
}

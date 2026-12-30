import { statusNote } from '@/domain/statusReason';
import { taskRun } from '@/domain/tasks';
import { ticketSignal } from '@/domain/ticketSignal';
import type { BoardColumn, Run, Ticket } from '@/domain/types';
import { lastMoveTo, type DoneTicket } from '@/domain/workPlan';
import { momentLabel } from '@/features/design-parts/labels';
import type { PlanTableRow } from '@/features/plan-table/PlanTable';
import { useTicketBook } from '@/features/ticket-book/useTicketBook';
import { useBoardsStore } from '@/store/boards';
import { useRunsStore } from '@/store/runs';

interface PlanRows {
  rowOf: (ticket: Ticket) => PlanTableRow;
  rowOfDone: (done: DoneTicket) => PlanTableRow;
}

export function usePlanRows(): PlanRows {
  const { tickets } = useBoardsStore();
  const { runs } = useRunsStore();
  const book = useTicketBook();
  const runsById = new Map(runs.map((run) => [run.id, run]));

  const since = (ticket: Ticket, run: Run | null) => {
    const started = lastMoveTo('doing', ticket);
    return started && `${run ? 'Agent' : 'You'} since ${momentLabel(started.at)}`;
  };
  const waits = (ticket: Ticket) =>
    `Waits for ${book
      .blockersOf(ticket)
      .map(({ key }) => key)
      .join(', ')}`;
  const aboutOf = (ticket: Ticket, run: Run | null): (string | null)[] => {
    const about: Record<BoardColumn, () => string | null> = {
      backlog: () => waits(ticket),
      ready: () => null,
      doing: () => since(ticket, run),
      review: () => (book.partsOf(ticket).length > 0 ? null : since(ticket, run)),
      done: () => null,
    };
    return [statusNote(ticket, run, book), about[book.columnOf(ticket)]()];
  };

  const nameOf = (ticket: Ticket) => ({
    ticket: ticket.key,
    title: ticket.title,
    parent: tickets.find(({ id }) => id === ticket.parentId),
  });

  return {
    rowOf: (ticket) => {
      const run = taskRun(ticket, runsById);
      return {
        ...nameOf(ticket),
        runId: run?.id,
        about: aboutOf(ticket, run).filter(Boolean).join('. '),
        ...ticketSignal(book.columnOf(ticket), run),
      };
    },
    rowOfDone: ({ ticket, change }) => ({
      ...nameOf(ticket),
      runId: ticket.history?.at(-1) === change ? taskRun(ticket, runsById)?.id : undefined,
      about: [change.reason === "Won't do" ? change.reason : null, momentLabel(change.at)].filter(Boolean).join('. '),
      ...ticketSignal('done', null),
    }),
  };
}

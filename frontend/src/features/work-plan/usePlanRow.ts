import { statusNote } from '@/domain/statusReason';
import { taskRun } from '@/domain/tasks';
import { ticketSignal } from '@/domain/ticketSignal';
import type { BoardColumn, Run, Ticket } from '@/domain/types';
import { lastMoveTo } from '@/domain/workPlan';
import { momentLabel } from '@/features/design-parts/labels';
import type { PlanTableRow } from '@/features/plan-table/PlanTable';
import { useTicketBook } from '@/features/ticket-book/useTicketBook';
import { useBoardsStore } from '@/store/boards';
import { useRunsStore } from '@/store/runs';

export function usePlanRow(): (ticket: Ticket) => PlanTableRow {
  const { tickets } = useBoardsStore();
  const { runs } = useRunsStore();
  const book = useTicketBook();
  const runsById = new Map(runs.map((run) => [run.id, run]));

  const times = (ticket: Ticket, run: Run | null, column: 'doing' | 'done') => {
    const at = lastMoveTo(column, ticket);
    const who = run ? 'Agent' : 'You';
    if (at === null) return null;
    return column === 'done' ? momentLabel(at) : `${who} since ${momentLabel(at)}`;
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
      doing: () => times(ticket, run, 'doing'),
      review: () => (book.partsOf(ticket).length > 0 ? null : times(ticket, run, 'doing')),
      done: () => times(ticket, run, 'done'),
    };
    return [statusNote(ticket, run, book), about[book.columnOf(ticket)]()];
  };

  return (ticket) => {
    const run = taskRun(ticket, runsById);
    return {
      ticket: ticket.key,
      title: ticket.title,
      runId: run?.id,
      parent: tickets.find(({ id }) => id === ticket.parentId),
      about: aboutOf(ticket, run).filter(Boolean).join('. '),
      ...ticketSignal(book.columnOf(ticket), run),
    };
  };
}

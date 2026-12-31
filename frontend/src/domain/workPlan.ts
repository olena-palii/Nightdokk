import { comparePriority } from './priority';
import { groupByDay } from './runDays';
import { isStartColumn } from './tasks';
import type { TicketBook } from './ticketBook';
import { isWontDo } from './tickets';
import { dayOf } from './today';
import type { BoardColumn, StatusChange, Ticket } from './types';

export interface DoneTicket {
  ticket: Ticket;
  change: StatusChange;
}

export interface WorkPlan {
  done: readonly { day: string; items: readonly DoneTicket[] }[];
  inProgress: readonly Ticket[];
  canStart: readonly Ticket[];
  next: readonly (readonly Ticket[])[];
  stuck: readonly Ticket[];
}

export const NEVER = Number.POSITIVE_INFINITY;

export function plannedSteps(tickets: readonly Ticket[], { columnOf, workBefore }: Pick<TicketBook, 'columnOf' | 'workBefore'>) {
  const steps = new Map<string, number>();
  const stepOf = (ticket: Ticket): number => {
    const known = steps.get(ticket.id);
    if (known !== undefined) return known;
    const column = columnOf(ticket);
    if (column === 'done') return isWontDo(ticket) ? NEVER : 0;
    const step = isStartColumn(column) ? 1 + Math.max(0, ...workBefore(ticket).map(stepOf)) : 1;
    steps.set(ticket.id, step);
    return step;
  };
  tickets.filter((ticket) => isStartColumn(columnOf(ticket))).forEach(stepOf);
  return steps;
}

export function inWorkOrder<T>(items: readonly T[], ticketOf: (item: T) => Ticket, { blocksCount }: Pick<TicketBook, 'blocksCount'>): T[] {
  return [...items].sort((a, b) => {
    const [first, second] = [ticketOf(a), ticketOf(b)];
    return comparePriority(first.priority, second.priority) || blocksCount(second) - blocksCount(first);
  });
}

export function lastMoveTo(column: BoardColumn, { history = [] }: Ticket): StatusChange | null {
  return history.filter(({ to }) => to === column).at(-1) ?? null;
}

function doneTickets(tickets: readonly Ticket[], { columnOf }: Pick<TicketBook, 'columnOf'>): DoneTicket[] {
  return tickets.flatMap((ticket) => {
    const change = columnOf(ticket) === 'done' ? lastMoveTo('done', ticket) : null;
    return change ? [{ ticket, change }] : [];
  });
}

const latestFirst = (a: DoneTicket, b: DoneTicket) =>
  b.change.at.localeCompare(a.change.at) || comparePriority(a.ticket.priority, b.ticket.priority);

export function workPlan(
  tickets: readonly Ticket[],
  book: Pick<TicketBook, 'columnOf' | 'partsOf' | 'workBefore' | 'blocksCount'>,
  done: readonly DoneTicket[] = doneTickets(tickets, book),
): WorkPlan {
  const listed = tickets.filter((ticket) => book.partsOf(ticket).length === 0 || book.columnOf(ticket) === 'review');
  const rows = inWorkOrder(listed, (ticket) => ticket, book);
  const inColumns = (...columns: BoardColumn[]) => rows.filter((ticket) => columns.includes(book.columnOf(ticket)));
  const steps = plannedSteps(rows, book);
  const waiting = inColumns('backlog');
  const numbers = [...new Set(waiting.map(({ id }) => steps.get(id) ?? NEVER))].filter((step) => step !== NEVER).sort((a, b) => a - b);
  return {
    done: groupByDay([...done].sort(latestFirst), ({ change }) => dayOf(change.at)),
    inProgress: inColumns('doing', 'review'),
    canStart: inColumns('ready'),
    next: numbers.map((number) => waiting.filter(({ id }) => steps.get(id) === number)),
    stuck: waiting.filter(({ id }) => steps.get(id) === NEVER),
  };
}

import { byPriority } from './priority';
import { groupByDay } from './runDays';
import { isStartColumn } from './tasks';
import type { TicketBook } from './ticketBook';
import { isWontDo } from './tickets';
import type { BoardColumn, Ticket } from './types';

export interface WorkPlan {
  done: readonly { day: string; items: readonly Ticket[] }[];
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

export function lastMoveTo(column: BoardColumn, { history = [] }: Ticket): string | null {
  return history.filter(({ to }) => to === column).at(-1)?.at ?? null;
}

const doneAt = (ticket: Ticket) => lastMoveTo('done', ticket) ?? '';
const dayOf = (at: string) => at.split(' ', 1)[0] ?? '';

export function workPlan(tickets: readonly Ticket[], book: Pick<TicketBook, 'columnOf' | 'partsOf' | 'workBefore'>): WorkPlan {
  const isRow = (ticket: Ticket) => book.partsOf(ticket).length === 0 || ['review', 'done'].includes(book.columnOf(ticket));
  const rows = byPriority(tickets.filter(isRow));
  const inColumns = (...columns: BoardColumn[]) => rows.filter((ticket) => columns.includes(book.columnOf(ticket)));
  const steps = plannedSteps(rows, book);
  const waiting = inColumns('backlog');
  const numbers = [...new Set(waiting.map(({ id }) => steps.get(id) ?? NEVER))].filter((step) => step !== NEVER).sort((a, b) => a - b);
  const finished = [...inColumns('done')].sort((a, b) => doneAt(b).localeCompare(doneAt(a)));
  return {
    done: groupByDay(finished, (ticket) => dayOf(doneAt(ticket))),
    inProgress: inColumns('doing', 'review'),
    canStart: inColumns('ready'),
    next: numbers.map((number) => waiting.filter(({ id }) => steps.get(id) === number)),
    stuck: waiting.filter(({ id }) => steps.get(id) === NEVER),
  };
}

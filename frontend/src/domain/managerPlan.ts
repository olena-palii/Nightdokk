import { designOfTicket } from './designPlaces';
import type { Design } from './designs';
import type { Manager } from './managers';
import type { TicketBook } from './ticketBook';
import type { Ticket } from './types';
import { workPlan, type DoneTicket, type WorkPlan } from './workPlan';

interface Span {
  from: string;
  to: string | null;
}

function spansOf(ticket: Ticket, { name, boards, archivedOn }: Manager, design: Design | null): Span[] {
  if (design) return design.managers.filter(({ manager }) => manager === name);
  const end = archivedOn ?? null;
  return boards.filter(({ boardId }) => boardId === ticket.boardId).map(({ from, to }) => ({ from, to: to ?? end }));
}

function doneIn(ticket: Ticket, { from, to }: Span): DoneTicket[] {
  const change = (ticket.history ?? []).filter(({ at }) => to === null || at < to).at(-1);
  return change?.to === 'done' && change.at >= from ? [{ ticket, change }] : [];
}

export function planOfManager(
  manager: Manager,
  { designs, tickets }: { designs: readonly Design[]; tickets: readonly Ticket[] },
  book: Pick<TicketBook, 'columnOf' | 'partsOf' | 'workBefore' | 'blocksCount'>,
): WorkPlan {
  const open: Ticket[] = [];
  const done: DoneTicket[] = [];
  for (const ticket of tickets) {
    const spans = spansOf(ticket, manager, designOfTicket(ticket, { designs, tickets }));
    if (book.columnOf(ticket) !== 'done' && spans.some(({ to }) => to === null)) open.push(ticket);
    else done.push(...spans.flatMap((span) => doneIn(ticket, span)).slice(-1));
  }
  return workPlan(open, book, done);
}

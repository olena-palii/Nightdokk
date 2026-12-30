import { isWontDo } from './tickets';
import type { TicketBook } from './ticketBook';
import type { Run, Ticket } from './types';

export type StatusNote = 'Run failed' | 'Cancelled by you' | 'All parts done' | "Won't do";

export const ALLOWED = 'You allowed a new run';

type Book = Pick<TicketBook, 'partsOf' | 'columnOf' | 'blockersOf'>;

const isAllowed = ({ work }: Ticket) => work.kind === 'agent' && work.allowed === true;

export function needsYourPermission(ticket: Ticket, run: Run | null): boolean {
  return run?.status.state === 'cancelled' && !isAllowed(ticket);
}

function stoppedNote(ticket: Ticket, run: Run | null): StatusNote | null {
  if (run?.status.state === 'failed') return 'Run failed';
  return needsYourPermission(ticket, run) ? 'Cancelled by you' : null;
}

export function statusNote(ticket: Ticket, run: Run | null, { partsOf, columnOf }: Book): StatusNote | null {
  const column = columnOf(ticket);
  if (column === 'done') return isWontDo(ticket) ? "Won't do" : null;
  if (column === 'review') return partsOf(ticket).length > 0 ? 'All parts done' : null;
  return stoppedNote(ticket, run);
}

function plainReason(ticket: Ticket, run: Run | null, book: Book): string | null {
  const column = book.columnOf(ticket);
  if (column === 'done') return ticket.work.kind === 'agent' ? 'Merged' : 'Closed by you';
  if (run?.status.state === 'cancelled') return ALLOWED;
  if (column === 'backlog' && book.blockersOf(ticket).length > 0) return null;
  return ticket.history?.at(-1)?.reason ?? null;
}

export function statusReasons(ticket: Ticket, run: Run | null, book: Book): string[] {
  const blockers = book.columnOf(ticket) === 'done' ? [] : book.blockersOf(ticket);
  const own = statusNote(ticket, run, book) ?? plainReason(ticket, run, book);
  return [...(own ? [own] : []), ...(blockers.length > 0 ? [`Waits for ${blockers.map(({ key }) => key).join(', ')}`] : [])];
}

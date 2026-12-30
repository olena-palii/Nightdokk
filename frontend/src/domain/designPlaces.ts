import { isClosed, type Design, type DesignPlace } from './designs';
import { parentsOf } from './tickets';
import type { Board, Ticket } from './types';

interface Places {
  designs: readonly Design[];
  boards: readonly Board[];
  tickets: readonly Ticket[];
}

const isAt = (place: DesignPlace, { place: other }: Design) => other?.kind === place.kind && other.id === place.id;

export function designOfTicket(ticket: Ticket, { designs, tickets }: Omit<Places, 'boards'>): Design | null {
  const byId = new Map(tickets.map((item) => [item.id, item]));
  const places: DesignPlace[] = [ticket, ...parentsOf(ticket, byId)].map(({ id }) => ({ kind: 'ticket', id }));
  for (const place of [...places, { kind: 'board' as const, id: ticket.boardId }]) {
    const design = designs.find((item) => isAt(place, item));
    if (design) return design;
  }
  return null;
}

export function ticketsOfDesign(design: Design, { designs, tickets }: Omit<Places, 'boards'>): Ticket[] {
  return tickets.filter((ticket) => designOfTicket(ticket, { designs, tickets }) === design);
}

export function placeRefusal(design: Design, place: DesignPlace, { designs, boards, tickets }: Places): string | null {
  if (isClosed(design)) return 'A closed design does not change.';
  const item = (place.kind === 'board' ? boards : tickets).find(({ id }) => id === place.id);
  if (!item) throw new Error(`Unknown ${place.kind} ${place.id}`);
  const boardId = 'boardId' in item ? item.boardId : item.id;
  if (boards.find(({ id }) => id === boardId)?.projectId !== design.projectId)
    return `${item.key} is in another project than ${design.id}.`;
  const taken = designs.find((other) => other.id !== design.id && isAt(place, other));
  return taken ? `${item.key} already has the design ${taken.id}.` : null;
}

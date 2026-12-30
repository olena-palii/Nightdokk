import type { DescriptionVersion, Ticket, TicketType } from './types';

export const TITLE_MAX = 200;

export function ticketType({ type = 'task' }: Pick<Ticket, 'type'>): TicketType {
  return type;
}

export function isTask(ticket: Pick<Ticket, 'type'>): boolean {
  return ticketType(ticket) !== 'story';
}

export function newTicket(fields: Pick<Ticket, 'id' | 'key' | 'boardId' | 'title'> & Partial<Ticket>): Ticket {
  return { parentId: null, work: { kind: 'human', column: 'backlog' }, priority: null, waitsFor: [], ...fields };
}

export function groupParts(tickets: readonly Ticket[]): ReadonlyMap<string, readonly Ticket[]> {
  const parts = new Map<string, Ticket[]>();
  for (const ticket of tickets) {
    if (ticket.parentId !== null) parts.set(ticket.parentId, [...(parts.get(ticket.parentId) ?? []), ticket]);
  }
  return parts;
}

export function descriptionOf({ versions = [] }: Pick<Ticket, 'versions'>): string {
  return versions.at(-1)?.text ?? '';
}

export function described(ticket: Pick<Ticket, 'versions'>, version: DescriptionVersion): readonly DescriptionVersion[] {
  const text = version.text.trim();
  const { versions = [] } = ticket;
  return text === descriptionOf(ticket) ? versions : [...versions, { ...version, text }];
}

export type TicketsById = ReadonlyMap<string, Ticket>;

export function parentsOf(ticket: Ticket, ticketsById: TicketsById): Ticket[] {
  const parent = ticket.parentId === null ? undefined : ticketsById.get(ticket.parentId);
  return parent ? [parent, ...parentsOf(parent, ticketsById)] : [];
}

export function laneOf(ticket: Ticket, ticketsById: TicketsById): Ticket | undefined {
  return parentsOf(ticket, ticketsById).find((parent) => !isTask(parent));
}

export function putInside(tickets: readonly Ticket[], ticketId: string, parent: Ticket): Ticket[] {
  const ticketsById = new Map(tickets.map((ticket) => [ticket.id, ticket]));
  return tickets.map((ticket) => {
    if (ticket.id === ticketId) return { ...ticket, parentId: parent.id, boardId: parent.boardId };
    const moves = parentsOf(ticket, ticketsById).some(({ id }) => id === ticketId);
    return moves ? { ...ticket, boardId: parent.boardId } : ticket;
  });
}

export function isWontDo({ work }: Ticket): boolean {
  return work.kind === 'human' && work.column === 'done' && work.wontDo === true;
}

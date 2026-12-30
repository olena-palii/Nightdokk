import { taskTypes, type BoardTask, type DescriptionVersion, type Story, type Ticket, type TicketType } from './types';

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

interface TicketLinks {
  tasks: readonly BoardTask[];
  stories: readonly Story[];
  issueLinked: boolean;
}

function toStoryRefusal(task: BoardTask, { stories, issueLinked }: TicketLinks): string | null {
  const story = stories.find(({ id }) => id === task.parentId);
  if (story) return `${task.key} is part of ${story.key}. Take it out of that story first.`;
  if (task.work.kind === 'agent') return `An agent works on ${task.key}, so it stays a task.`;
  if (task.work.kind === 'to_start') return `${task.key} is assigned to an agent. Assign it to yourself first.`;
  return issueLinked ? `${task.key} fixes an issue. Unlink the issue first.` : null;
}

export function typeRefusal(ticket: Ticket, type: TicketType, links: TicketLinks): string | null {
  if (isTask(ticket)) return type === 'story' ? toStoryRefusal(ticket, links) : null;
  const inside = links.tasks.filter(({ parentId }) => parentId === ticket.id).length;
  if (type === 'story' || inside === 0) return null;
  return `${ticket.key} has ${String(inside)} ${inside === 1 ? 'task' : 'tasks'}. Take them out of the story first.`;
}

export function possibleTypes(ticket: Ticket, links: TicketLinks): TicketType[] {
  return [...taskTypes, 'story' as const].filter((type) => typeRefusal(ticket, type, links) === null);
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

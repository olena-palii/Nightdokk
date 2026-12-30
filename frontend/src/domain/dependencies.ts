import { addToListOf } from './lists';
import { groupParts, isTask, parentsOf, putInside } from './tickets';
import type { Ticket } from './types';

type Point = `${'start' | 'finish'} ${string}`;
type Graph = (point: Point) => readonly Point[];

const idOf = (point: Point) => point.slice(point.indexOf(' ') + 1);

function whatItNeeds(tickets: readonly Ticket[]): Graph {
  const byId = new Map(tickets.map((ticket) => [ticket.id, ticket]));
  const parts = groupParts(tickets);
  return (point) => {
    const id = idOf(point);
    if (point.startsWith('finish')) return [`start ${id}`, ...(parts.get(id) ?? []).map((part): Point => `finish ${part.id}`)];
    const { waitsFor = [], parentId = null } = byId.get(id) ?? {};
    return [...waitsFor.map((other): Point => `finish ${other}`), ...(parentId === null ? [] : [`start ${parentId}` as const])];
  };
}

function pathBack(from: Point, next: Graph): Point[] | null {
  const previous = new Map<Point, Point>();
  const queue = [from];
  for (let point = queue.shift(); point !== undefined; point = queue.shift()) {
    for (const reached of next(point)) {
      if (previous.has(reached)) continue;
      previous.set(reached, point);
      queue.push(reached);
      if (reached !== from) continue;
      const path = [from];
      for (let step = point; step !== from; step = previous.get(step) ?? from) path.unshift(step);
      return [from, ...path];
    }
  }
  return null;
}

export function circleRefusal(tickets: readonly Ticket[], id: string): string | null {
  const next = whatItNeeds(tickets);
  const path = pathBack(`start ${id}`, next) ?? pathBack(`finish ${id}`, next);
  if (!path) return null;
  const keyOf = new Map(tickets.map((ticket) => [ticket.id, ticket.key]));
  const keys = path.map((point) => keyOf.get(idOf(point)) ?? idOf(point));
  const chain = keys.filter((key, index) => key !== keys[index - 1]);
  return `${keyOf.get(id) ?? id} would wait for itself: ${chain.join(' → ')}.`;
}

export function partRefusal(
  tickets: readonly Ticket[],
  projectOf: (ticket: Ticket) => string,
  ticket: Ticket,
  parent: Ticket,
): string | null {
  if (ticket.id === parent.id) return `${ticket.key} cannot be part of itself.`;
  if (ticket.parentId === parent.id) return `${ticket.key} is already part of ${parent.key}.`;
  if (projectOf(ticket) !== projectOf(parent)) return `${parent.key} is in another project than ${ticket.key}.`;
  const above = parentsOf(parent, new Map(tickets.map((item) => [item.id, item])));
  if (above.some(({ id }) => id === ticket.id)) return `${parent.key} is already inside ${ticket.key}.`;
  return circleRefusal(putInside(tickets, ticket.id, parent), ticket.id);
}

export function dependencyRefusal(
  tickets: readonly Ticket[],
  projectOf: (ticket: Ticket) => string,
  ticketId: string,
  dependencyId: string,
): string | null {
  const byId = new Map(tickets.map((ticket) => [ticket.id, ticket]));
  const ticket = byId.get(ticketId);
  const dependency = byId.get(dependencyId);
  if (!ticket || !dependency) throw new Error(`Unknown ticket ${ticket ? dependencyId : ticketId}`);
  if (ticket.id === dependency.id) return `${ticket.key} cannot wait for itself.`;
  if (projectOf(ticket) !== projectOf(dependency)) {
    return `${ticket.key} can only wait for tickets of its own project, and ${dependency.key} is in another.`;
  }
  if (ticket.waitsFor.includes(dependency.id)) return `${ticket.key} already waits for ${dependency.key}.`;
  return circleRefusal(addToListOf(tickets, ticketId, 'waitsFor', dependencyId), ticketId);
}

export function blockedTaskCount(ticketId: string, tickets: readonly Ticket[], isDone: (ticket: Ticket) => boolean): number {
  const open = tickets.filter((ticket) => !isDone(ticket));
  const parts = groupParts(open);
  const parentOf = new Map(open.map(({ id, parentId }) => [id, parentId]));
  const openIds = new Set(parentOf.keys());
  const holds: Graph = (point) => {
    const id = idOf(point);
    if (point.startsWith('start')) return [`finish ${id}`, ...(parts.get(id) ?? []).map((part): Point => `start ${part.id}`)];
    const parentId = parentOf.get(id);
    const waiting = open.filter(({ waitsFor }) => waitsFor.includes(id)).map((other): Point => `start ${other.id}`);
    return parentId && openIds.has(parentId) ? [...waiting, `finish ${parentId}`] : waiting;
  };
  const reached = new Set<Point>([`finish ${ticketId}`]);
  for (const point of reached) holds(point).forEach((next) => reached.add(next));
  const withParts = groupParts(tickets);
  const isWork = (ticket: Ticket) => isTask(ticket) && !withParts.has(ticket.id);
  return open.filter((ticket) => ticket.id !== ticketId && isWork(ticket) && reached.has(`start ${ticket.id}`)).length;
}

export function openDependencies(ticket: Ticket, ticketsById: ReadonlyMap<string, Ticket>, isDone: (ticket: Ticket) => boolean): Ticket[] {
  return ticket.waitsFor
    .map((id) => {
      const dependency = ticketsById.get(id);
      if (!dependency) throw new Error(`Ticket ${ticket.id} waits for unknown ticket ${id}`);
      return dependency;
    })
    .filter((dependency) => !isDone(dependency));
}

export function dependents(ticket: Ticket, tickets: readonly Ticket[]): Ticket[] {
  return tickets.filter((other) => other.waitsFor.includes(ticket.id));
}

export function relatedTickets(ticket: Ticket, tickets: readonly Ticket[]): Ticket[] {
  return tickets.filter((other) => ticket.relatedTo?.includes(other.id) || other.relatedTo?.includes(ticket.id));
}

export function relationRefusal(ticket: Ticket, other: Ticket, tickets: readonly Ticket[]): string | null {
  if (ticket.id === other.id) return `${ticket.key} cannot be related to itself.`;
  if (relatedTickets(ticket, tickets).some(({ id }) => id === other.id)) return `${ticket.key} is already related to ${other.key}.`;
  return null;
}

import type { Design } from './designs';
import { managerOfBoard } from './managerBoards';
import type { Manager } from './managers';
import { ticketBook } from './ticketBook';
import { parentsOf } from './tickets';
import type { Run, Ticket } from './types';

interface Work {
  designs: readonly Design[];
  tickets: readonly Ticket[];
}

export function storyOfDesign({ storyId }: Design, tickets: readonly Ticket[]): Ticket | null {
  return tickets.find(({ id }) => id === storyId) ?? null;
}

export function designOfStory({ id }: Ticket, designs: readonly Design[]): Design | null {
  return designs.find(({ storyId }) => storyId === id) ?? null;
}

export function designOfTicket(ticket: Ticket, { designs, tickets }: Work): Design | null {
  const byId = new Map(tickets.map((item) => [item.id, item]));
  for (const item of [ticket, ...parentsOf(ticket, byId)]) {
    const design = designOfStory(item, designs);
    if (design) return design;
  }
  return null;
}

export function ticketsOfDesign(design: Design, work: Work): Ticket[] {
  return work.tickets.filter((ticket) => designOfTicket(ticket, work) === design);
}

export function designFinished(design: Design, { tickets, runs }: { tickets: readonly Ticket[]; runs: readonly Run[] }): boolean {
  const story = storyOfDesign(design, tickets);
  return story !== null && ticketBook(tickets, runs).columnOf(story) === 'done';
}

export function managerOfDesign(design: Design, { managers, tickets }: { managers: readonly Manager[]; tickets: readonly Ticket[] }) {
  return managerOfBoard(managers, storyOfDesign(design, tickets)?.boardId);
}

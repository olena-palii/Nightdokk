import { isClosed, type Design } from './designs';
import { managerOfBoard } from './managerBoards';
import type { Manager } from './managers';
import { parentsOf, ticketType } from './tickets';
import type { Board, Ticket } from './types';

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

export function storyRefusal(
  design: Design,
  ticket: Ticket,
  { designs, tickets, boards }: Work & { boards: readonly Board[] },
): string | null {
  if (isClosed(design)) return 'A closed design gets no new story.';
  if (ticketType(ticket) !== 'story') return `${ticket.key} is not a story.`;
  if (boards.find(({ id }) => id === ticket.boardId)?.projectId !== design.projectId)
    return `${ticket.key} is in another project than ${design.id}.`;
  const taken = designOfStory(ticket, designs);
  if (taken) return `${ticket.key} already has the design ${taken.id}.`;
  const story = storyOfDesign(design, tickets);
  return story ? `${design.id} already has the story ${story.key}.` : null;
}

export function managerOfDesign(design: Design, { managers, tickets }: { managers: readonly Manager[]; tickets: readonly Ticket[] }) {
  return managerOfBoard(managers, storyOfDesign(design, tickets)?.boardId);
}

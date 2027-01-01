import { textOf } from './designText';
import type { Design } from './designs';
import { splitReferences } from './references';
import { descriptionOf } from './tickets';
import type { Ticket } from './types';

export interface Mentions {
  tickets: Ticket[];
  designs: Design[];
}

const has = (text: string, id: string) => splitReferences(text).some((part) => part.reference && part.text === id);

export function mentionsOf(id: string, { designs, tickets }: { designs: readonly Design[]; tickets: readonly Ticket[] }): Mentions {
  return {
    tickets: tickets.filter((ticket) =>
      [descriptionOf(ticket), ...(ticket.comments ?? []).map(({ text }) => text)].some((text) => has(text, id)),
    ),
    designs: designs.filter((design) => design.id !== id && has(textOf(design), id)),
  };
}

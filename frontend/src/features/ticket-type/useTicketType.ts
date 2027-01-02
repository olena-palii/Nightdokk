import { ticketType } from '@/domain/tickets';
import type { Ticket, TicketType } from '@/domain/types';
import { designOfStory } from '@/domain/designStories';
import { useDesignsStore } from '@/store/designs';
import { useBoardsStore } from '@/store/boards';

export function useTicketType(ticket: Ticket) {
  const { setTicketType } = useBoardsStore();
  const design = designOfStory(ticket, useDesignsStore().designs);
  return {
    type: ticketType(ticket),
    title: ticket.title,
    fixedReason: design ? 'A story with a design stays a story.' : undefined,
    onChange: (type: TicketType) => setTicketType(ticket.id, type),
  };
}

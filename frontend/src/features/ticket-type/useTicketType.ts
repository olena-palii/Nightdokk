import { ticketType } from '@/domain/tickets';
import type { Ticket, TicketType } from '@/domain/types';
import { useBoardsStore } from '@/store/boards';

export function useTicketType(ticket: Ticket) {
  const { setTicketType } = useBoardsStore();
  return {
    type: ticketType(ticket),
    title: ticket.title,
    onChange: (type: TicketType) => setTicketType(ticket.id, type),
  };
}

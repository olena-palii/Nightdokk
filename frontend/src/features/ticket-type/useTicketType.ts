import { possibleTypes, ticketType, typeRefusal } from '@/domain/tickets';
import type { Ticket, TicketType } from '@/domain/types';
import { useBoardsStore } from '@/store/boards';
import { useIssuesStore } from '@/store/issues';

export function useTicketType(ticket: Ticket) {
  const { tasks, stories, setTicketType } = useBoardsStore();
  const { issues } = useIssuesStore();
  const links = { tasks, stories, issueLinked: issues.some(({ taskIds }) => taskIds.includes(ticket.id)) };
  return {
    type: ticketType(ticket),
    types: possibleTypes(ticket, links),
    fixedBecause: typeRefusal(ticket, 'task', links),
    title: ticket.title,
    onChange: (type: TicketType) => setTicketType(ticket.id, type),
  };
}

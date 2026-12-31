import { useTicketBook } from '@/features/ticket-book/useTicketBook';
import { useBoardsStore } from '@/store/boards';

export function useOpenTicketsNote(boardId: string | null): string {
  const { tickets } = useBoardsStore();
  const { partsOf, isDone } = useTicketBook();
  const open = tickets.filter((ticket) => ticket.boardId === boardId && partsOf(ticket).length === 0 && !isDone(ticket)).length;
  if (open === 0) return '';
  return open === 1 ? '1 ticket is still open.' : `${String(open)} tickets are still open.`;
}

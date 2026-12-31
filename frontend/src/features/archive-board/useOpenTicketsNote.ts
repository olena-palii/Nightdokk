import { openRows } from '@/domain/workPlan';
import { useTicketBook } from '@/features/ticket-book/useTicketBook';
import { useBoardsStore } from '@/store/boards';

export function useOpenTicketsNote(boardId: string | null): string {
  const { tickets } = useBoardsStore();
  const ofBoard = tickets.filter((ticket) => ticket.boardId === boardId);
  const open = openRows(ofBoard, useTicketBook()).length;
  if (open === 0) return '';
  return open === 1 ? '1 ticket is still open.' : `${String(open)} tickets are still open.`;
}

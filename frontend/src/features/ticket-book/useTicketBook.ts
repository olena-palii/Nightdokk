import { useMemo } from 'react';
import { ticketBook } from '@/domain/ticketBook';
import { useBoardsStore } from '@/store/boards';
import { useRunsStore } from '@/store/runs';

export function useTicketBook() {
  const { tickets } = useBoardsStore();
  const { runs } = useRunsStore();
  return useMemo(() => ticketBook(tickets, runs), [tickets, runs]);
}

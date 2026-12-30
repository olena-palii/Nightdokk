import { useCallback } from 'react';
import { ticketProjectId } from '@/domain/tasks';
import type { Board, Ticket } from '@/domain/types';

export function useProjectOfTask(boards: readonly Board[]) {
  return useCallback((ticket: Ticket) => ticketProjectId(ticket, boards), [boards]);
}

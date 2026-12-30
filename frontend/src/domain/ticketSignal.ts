import { runSignal, type StageBoxState } from './stages';
import type { BoardColumn, Run } from './types';

export interface TicketSignal {
  state: StageBoxState;
  label: string;
}

const COLUMN_SIGNALS: Record<BoardColumn, TicketSignal> = {
  backlog: { state: 'not_started', label: 'Not started' },
  ready: { state: 'not_started', label: 'Not started' },
  doing: { state: 'working', label: 'Working' },
  review: { state: 'review_ready', label: 'Review' },
  done: { state: 'done', label: 'Done' },
};

export function ticketSignal(column: BoardColumn, run: Run | null): TicketSignal {
  return run ? runSignal(run) : COLUMN_SIGNALS[column];
}

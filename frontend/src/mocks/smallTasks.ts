import { newTicket } from '@/domain/tickets';
import type { Board, BoardTask, StatusChange } from '@/domain/types';

const board = (projectId: string, id: string, key: string): Board => ({ id, key, projectId, name: 'Small tasks', small: true });

export const SMALL_BOARDS: readonly Board[] = [
  board('nightdokk', 'brd-small-nd', 'ND-2'),
  board('grand-capital', 'brd-small-gc', 'GC-20'),
  board('orbit-audio', 'brd-small-oa', 'OA-9'),
];

const task = (id: string, key: string, title: string, column: 'ready' | 'doing' | 'review' | 'done'): BoardTask => ({
  ...newTicket({ id, key, boardId: 'brd-small-nd', title }),
  work: { kind: 'human', column },
});

const CLOSED_EARLIER: StatusChange[] = [
  { at: '2026-11-27 10:10', from: null, to: 'ready', by: 'You', reason: 'Created' },
  { at: '2026-11-28 16:40', from: 'ready', to: 'done', by: 'You', reason: 'Closed by you' },
];

export const SMALL_TASKS: readonly BoardTask[] = [
  task('tsk-small-1', 'ND-28', 'Rename Knowledge to Notes', 'ready'),
  task('tsk-small-2', 'ND-30', 'Error on the tablet after an update', 'doing'),
  task('tsk-small-3', 'ND-34', 'Count tokens once', 'doing'),
  task('tsk-small-4', 'ND-56', 'Issues: same button as other pages', 'review'),
  task('tsk-small-5', 'ND-57', 'Right number for free disk space', 'done'),
  task('tsk-small-6', 'ND-58', 'Show why a start failed', 'done'),
  { ...task('tsk-small-7', 'ND-74', 'Keep the chosen theme after a restart', 'done'), history: CLOSED_EARLIER },
];

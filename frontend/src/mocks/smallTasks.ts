import { newTicket } from '@/domain/tickets';
import type { Board, BoardTask, StatusChange } from '@/domain/types';
import { mergedAt } from './homeRuns';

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

const merged = (ticket: BoardTask, runId: string, time: string): BoardTask => ({
  ...ticket,
  work: { kind: 'agent', runId },
  history: mergedAt(time),
});

const CLOSED_EARLIER: StatusChange[] = [
  { at: '2026-11-27 10:10', from: null, to: 'ready', by: 'You', reason: 'Created' },
  { at: '2026-11-28 16:40', from: 'ready', to: 'done', by: 'You', reason: 'Closed by you' },
];

export const SMALL_TASKS: readonly BoardTask[] = [
  task('tsk-small-1', 'ND-28', 'Rename Knowledge to Notes', 'ready'),
  task('tsk-small-2', 'ND-30', 'Error on the tablet after an update', 'doing'),
  task('tsk-small-3', 'ND-34', 'Count tokens once', 'doing'),
  merged(task('tsk-small-4', 'ND-56', 'Write the how-to for adding a project', 'done'), 'run-084', '10:20'),
  merged(task('tsk-small-5', 'ND-57', 'Split the run store into slices', 'done'), 'run-081', '09:05'),
  merged(task('tsk-small-6', 'ND-58', "Rename the session states to the API's words", 'done'), 'run-083', '08:30'),
  { ...task('tsk-small-7', 'ND-74', 'Keep the chosen theme after a restart', 'done'), history: CLOSED_EARLIER },
];

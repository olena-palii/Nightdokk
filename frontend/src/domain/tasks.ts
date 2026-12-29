import { openDependencies } from './dependencies';
import type { Board, BoardColumn, BoardTask, Run, TaskComment, Ticket } from './types';

export type RunsById = ReadonlyMap<string, Run>;

export function taskRun(task: BoardTask, runsById: RunsById): Run | null {
  if (task.work.kind !== 'agent') return null;
  const run = runsById.get(task.work.runId);
  if (!run) throw new Error(`Task ${task.id} links to unknown run ${task.work.runId}`);
  return run;
}

export function runColumn(run: Run): BoardColumn {
  if (run.status.state === 'cancelled') return 'done';
  if (run.planning) return 'ready';
  if (run.status.state === 'completed') {
    return run.pr?.review === 'awaiting_you' ? 'review' : 'done';
  }
  return run.stage === 'review' ? 'review' : 'doing';
}

export function taskColumn(task: BoardTask, runsById: RunsById): BoardColumn {
  if (task.work.kind === 'human') return task.work.column;
  const run = taskRun(task, runsById);
  return run ? runColumn(run) : 'ready';
}

export function startColumn(task: BoardTask, tasksById: ReadonlyMap<string, BoardTask>, runsById: RunsById): BoardColumn {
  const isDone = (other: BoardTask) => taskColumn(other, runsById) === 'done';
  return openDependencies(task, tasksById, isDone).length > 0 ? 'backlog' : 'ready';
}

export function isStartColumn(column: BoardColumn): boolean {
  return column === 'backlog' || column === 'ready';
}

export function boardColumn(task: BoardTask, tasksById: ReadonlyMap<string, BoardTask>, runsById: RunsById): BoardColumn {
  const column = taskColumn(task, runsById);
  return task.work.kind !== 'agent' && isStartColumn(column) ? startColumn(task, tasksById, runsById) : column;
}

export function ticketProjectId(ticket: Ticket, boards: readonly Board[]): string {
  const board = boards.find((item) => item.id === ticket.boardId);
  if (!board) throw new Error(`Ticket ${ticket.id} has no board`);
  return board.projectId;
}

export function openChecks(task: Ticket): TaskComment[] {
  return (task.comments ?? []).filter(({ kind, checked }) => kind === 'must_check' && !checked);
}

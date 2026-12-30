import type { Board, BoardColumn, BoardTask, Run, TaskComment, Ticket } from './types';

export type RunsById = ReadonlyMap<string, Run>;

export function taskRun(task: BoardTask, runsById: RunsById): Run | null {
  if (task.work.kind !== 'agent') return null;
  const run = runsById.get(task.work.runId);
  if (!run) throw new Error(`Task ${task.id} links to unknown run ${task.work.runId}`);
  return run;
}

export function runColumn(run: Run): BoardColumn {
  const { state } = run.status;
  if (state === 'cancelled' || state === 'failed') return 'ready';
  if (state === 'completed') return run.pr?.state === 'merged' ? 'done' : 'review';
  return run.stage === 'review' && !run.planning ? 'review' : 'doing';
}

export function isStartColumn(column: BoardColumn): boolean {
  return column === 'backlog' || column === 'ready';
}

export function ticketProjectId(ticket: Ticket, boards: readonly Board[]): string {
  const board = boards.find((item) => item.id === ticket.boardId);
  if (!board) throw new Error(`Ticket ${ticket.id} has no board`);
  return board.projectId;
}

export function openChecks(task: Ticket): TaskComment[] {
  return (task.comments ?? []).filter(({ kind, checked }) => kind === 'must_check' && !checked);
}

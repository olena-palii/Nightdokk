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
  const { state } = run.status;
  if (state === 'cancelled' || state === 'failed') return 'ready';
  if (state === 'completed') return run.pr?.state === 'merged' ? 'done' : 'review';
  return run.stage === 'review' && !run.planning ? 'review' : 'doing';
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
  return isStartColumn(column) ? startColumn(task, tasksById, runsById) : column;
}

function blockersText(task: BoardTask, tasksById: ReadonlyMap<string, BoardTask>, runsById: RunsById): string {
  const isDone = (other: BoardTask) => taskColumn(other, runsById) === 'done';
  const keys = openDependencies(task, tasksById, isDone).map(({ key }) => key);
  return `${task.key} waits for ${keys.join(', ')}.`;
}

export function moveRefusal(
  task: BoardTask,
  column: BoardColumn,
  tasksById: ReadonlyMap<string, BoardTask>,
  runsById: RunsById,
): string | null {
  if (task.work.kind !== 'human') return `${task.key} is assigned to an agent, so its status follows the run.`;
  const current = boardColumn(task, tasksById, runsById);
  if (current === column) return null;
  if (current === 'backlog') return blockersText(task, tasksById, runsById);
  if (!isStartColumn(column) || startColumn(task, tasksById, runsById) === column) return null;
  return column === 'ready' ? blockersText(task, tasksById, runsById) : `Nothing blocks ${task.key}, so it cannot go to Waiting.`;
}

export function ticketProjectId(ticket: Ticket, boards: readonly Board[]): string {
  const board = boards.find((item) => item.id === ticket.boardId);
  if (!board) throw new Error(`Ticket ${ticket.id} has no board`);
  return board.projectId;
}

export function openChecks(task: Ticket): TaskComment[] {
  return (task.comments ?? []).filter(({ kind, checked }) => kind === 'must_check' && !checked);
}

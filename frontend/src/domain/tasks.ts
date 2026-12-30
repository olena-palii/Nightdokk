import type { Board, BoardColumn, BoardTask, Run, Story } from './types';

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

export function taskProjectId(task: BoardTask, stories: readonly Story[], boards: readonly Board[]): string {
  const boardId = stories.find((story) => story.id === task.storyId)?.boardId;
  const board = boards.find((item) => item.id === boardId);
  if (!board) throw new Error(`Task ${task.id} has no board`);
  return board.projectId;
}

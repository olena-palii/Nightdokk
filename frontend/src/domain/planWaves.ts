import { activitySignal, type StageBoxState } from './stages';
import { runColumn, taskRun, type RunsById } from './tasks';
import type { BoardColumn, BoardTask, Run } from './types';

export interface PlannedTask {
  ticket: string;
  runId?: string;
}

export interface Wave {
  from?: string;
  to?: string;
  waitsFor?: string;
  tasks: readonly PlannedTask[];
}

export interface PlanRow {
  ticket: string;
  task: BoardTask | null;
  run: Run | null;
  state: StageBoxState;
  label: string;
}

export interface PlanWave extends Omit<Wave, 'tasks'> {
  number: number;
  rows: readonly PlanRow[];
}

const COLUMN_STATES: Record<BoardColumn, Pick<PlanRow, 'state' | 'label'>> = {
  backlog: { state: 'not_started', label: 'Not started' },
  ready: { state: 'not_started', label: 'Not started' },
  doing: { state: 'working', label: 'Working' },
  review: { state: 'review_ready', label: 'Review' },
  done: { state: 'done', label: 'Done' },
};

function runSignalInPlan(run: Run): Pick<PlanRow, 'state' | 'label'> {
  const finished = runColumn(run) === 'done' && run.status.state !== 'cancelled';
  return finished ? COLUMN_STATES.done : activitySignal(run);
}

function planRow({ ticket, runId }: PlannedTask, tasks: readonly BoardTask[], runs: RunsById): PlanRow {
  const task = tasks.find((item) => item.key === ticket) ?? null;
  const run = (task && taskRun(task, runs)) ?? runs.get(runId ?? '') ?? null;
  if (run) {
    return { ticket, task, run, ...runSignalInPlan(run) };
  }
  const column = task?.work.kind === 'human' ? task.work.column : 'backlog';
  return { ticket, task, run, ...COLUMN_STATES[column] };
}

export function planWaves(waves: readonly Wave[], tasks: readonly BoardTask[], runs: RunsById): PlanWave[] {
  return waves.map((wave, index) => ({ ...wave, number: index + 1, rows: wave.tasks.map((item) => planRow(item, tasks, runs)) }));
}

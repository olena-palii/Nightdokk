import { taskRun, type RunsById } from './tasks';
import { ticketSignal, type TicketSignal } from './ticketSignal';
import type { BoardTask, Run } from './types';

export interface PlannedTask {
  ticket: string;
  source?: { version: number; lines: readonly number[] };
  runId?: string;
}

export interface Wave {
  from?: string;
  to?: string;
  waitsFor?: string;
  tasks: readonly PlannedTask[];
}

export interface PlanRow extends TicketSignal {
  ticket: string;
  task: BoardTask | null;
  run: Run | null;
}

export interface PlanWave extends Omit<Wave, 'tasks'> {
  number: number;
  rows: readonly PlanRow[];
}

function planRow({ ticket, runId }: PlannedTask, tasks: readonly BoardTask[], runs: RunsById): PlanRow {
  const task = tasks.find((item) => item.key === ticket) ?? null;
  const run = (task && taskRun(task, runs)) ?? runs.get(runId ?? '') ?? null;
  const column = task?.work.kind === 'human' ? task.work.column : 'backlog';
  return { ticket, task, run, ...ticketSignal(column, run) };
}

export function planWaves(waves: readonly Wave[], tasks: readonly BoardTask[], runs: RunsById): PlanWave[] {
  return waves.map((wave, index) => ({ ...wave, number: index + 1, rows: wave.tasks.map((item) => planRow(item, tasks, runs)) }));
}

import type { ListedState } from './orchestratorRuns';
import type { RunDetail, RunStep } from './runDetails';
import type { StepState } from './types';

export interface StepTime {
  start: number;
  minutes: number;
}

const minutesBetween = (from: number, to: number) => Math.max(0, Math.floor((to - from) / 60_000));

export function stepTime(
  run: Pick<RunDetail, 'started_at' | 'finished_at'>,
  step: Pick<RunStep, 'started_at' | 'finished_at'>,
  now: number,
): StepTime | null {
  if (step.started_at === null) return null;
  const began = Date.parse(step.started_at);
  const start = minutesBetween(run.started_at === null ? began : Date.parse(run.started_at), began);
  const ended = step.finished_at ?? run.finished_at;
  return { start, minutes: minutesBetween(began, ended === null ? now : Date.parse(ended)) };
}

export const STEP_STATE: Record<ListedState, StepState> = {
  queued: 'pending',
  provisioning: 'running',
  running: 'running',
  waiting_input: 'waiting',
  paused_limit: 'waiting',
  paused_user: 'waiting',
  completed: 'done',
  failed: 'failed',
  cancelled: 'cancelled',
};

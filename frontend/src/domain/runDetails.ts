import type { ListedReason, ListedRun, ListedState } from './orchestratorRuns';

export interface OpenQuestion {
  session_id: string;
  id: number;
  prompt: string;
}

export interface OpenApproval {
  session_id: string;
}

export interface RunDetail extends ListedRun {
  approval: OpenApproval | null;
  question: OpenQuestion | null;
  session_ids: readonly string[];
  tags: readonly string[];
}

export interface RunStep {
  id: string;
  title: string;
  state: ListedState;
  reason: ListedReason | null;
  agent: string;
  step_id: string | null;
  started_at: string | null;
  finished_at: string | null;
  models: readonly string[];
  usage: { input_tokens: number; output_tokens: number };
}

export function stepSeconds(step: Pick<RunStep, 'started_at' | 'finished_at'>, now: number): number | null {
  if (step.started_at === null) return null;
  const end = step.finished_at === null ? now : Date.parse(step.finished_at);
  return Math.max(0, Math.round((end - Date.parse(step.started_at)) / 1000));
}

export function whyDetail(run: Pick<RunDetail, 'current_step_id' | 'question'>, fallback: string): string {
  if (run.question === null) return fallback;
  return run.current_step_id === null ? 'Waiting for your answer' : `Waiting for your answer in step ${run.current_step_id}`;
}

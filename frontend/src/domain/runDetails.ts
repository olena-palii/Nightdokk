import type { ListedReason, ListedRun, ListedState } from './orchestratorRuns';

export interface RunDetail extends ListedRun {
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

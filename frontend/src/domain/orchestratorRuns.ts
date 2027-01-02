export const RUN_STAGES = ['work', 'checks', 'agent_review', 'review'] as const;
export type RunStageId = (typeof RUN_STAGES)[number];
export const RUN_STAGE_LABELS: Record<RunStageId, { label: string; shortLabel: string }> = {
  work: { label: 'Work', shortLabel: 'Work' },
  checks: { label: 'Checks', shortLabel: 'G1 Checks' },
  agent_review: { label: 'Agent review', shortLabel: 'G2 Review' },
  review: { label: 'You', shortLabel: 'You' },
};
export const SKIPPED_STAGE_NOTES: Partial<Record<RunStageId, string>> = {
  checks: 'No checks ran',
  agent_review: 'No agent review yet',
};
export type ListedState =
  'queued' | 'provisioning' | 'running' | 'waiting_input' | 'paused_limit' | 'paused_user' | 'completed' | 'failed' | 'cancelled';

export type QueueProblem =
  'disk_full' | 'disk_unchecked' | 'image_missing' | 'image_unchecked' | 'usage_limit' | 'signed_out' | 'github' | 'overloaded';

export type RoundsCause = 'checks' | 'forbidden_mention' | 'conflict' | 'comments';

export type ListedReason =
  | { kind: 'held'; hold: { kind: QueueProblem; message: string; until: string | null } }
  | { kind: 'usage_limit'; resume_at: string }
  | { kind: 'node_unavailable' | 'no_connection' | 'cancelling' }
  | { kind: 'signed_out'; provider: string }
  | { kind: 'overloaded'; provider: string; resume_at: string }
  | { kind: 'retrying'; resume_at: string; error: string }
  | { kind: 'session_failed'; error: string | null }
  | { kind: 'profile_unreadable'; error: string }
  | { kind: 'step_failed' | 'retries_exhausted'; step_id: string }
  | { kind: 'rounds_exhausted'; step_id: string; rounds: number; cause?: RoundsCause }
  | { kind: 'launch_failed' | 'branch_fetch_failed'; step_id: string; error: string };

export interface OpenQuestion {
  session_id: string;
  id: number;
  prompt: string;
}

export interface OpenApproval {
  session_id: string;
}

export type RequestQuestion =
  'broken' | 'no_checks' | 'silent' | 'other_head' | 'signed_out' | 'no_right' | 'refused' | 'branch_moved' | 'no_github' | 'elsewhere';

export type RequestAnswer = 'checks/skip' | 'checks/again' | 'conflict/fix' | 'merge';

export interface RequestMerge {
  state: 'wanted' | 'sending' | 'refused' | 'merged';
  message: string | null;
}

export interface RunPullRequest {
  merge?: RequestMerge | null;
  commit: string | null;
  number: number | null;
  url: string | null;
  state: 'open' | 'closed' | 'merged' | null;
  judgement: { verdict: string; checks?: readonly string[]; passed?: number; total?: number; conflict?: boolean } | null;
  problem: string | null;
  message: string | null;
  question: RequestQuestion | null;
}

export interface ListedRun {
  approval: OpenApproval | null;
  pull_request: RunPullRequest | null;
  question: OpenQuestion | null;
  stage: RunStageId;
  skipped_stages: readonly RunStageId[];
  id: string;
  title: string;
  state: ListedState;
  reason: ListedReason | null;
  usage: { input_tokens: number; output_tokens: number };
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
  updated_at: string;
}

export type Connection = 'loading' | 'live' | 'offline';

export const STATE_LABEL: Record<ListedState, string> = {
  queued: 'Queued',
  provisioning: 'Working',
  running: 'Working',
  waiting_input: 'Needs you',
  paused_limit: 'Paused',
  paused_user: 'Paused',
  completed: 'Done',
  failed: 'Failed',
  cancelled: 'Cancelled',
};

export const READY_LABEL = 'Ready for your review';

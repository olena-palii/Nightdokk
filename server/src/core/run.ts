import { z } from 'zod';
import { Id } from './ids.ts';
import { model } from './model.ts';
import { CommitSha } from './project.ts';
import { Time } from './time.ts';

const StepId = z.string().min(1);

export const OrchestratorRunState = z.enum(['queued', 'running', 'waiting_input', 'paused_limit', 'completed', 'failed', 'cancelled']);
export type OrchestratorRunState = z.infer<typeof OrchestratorRunState>;

export const SessionFailedReason = model({ kind: z.literal('session_failed'), error: z.string().nullable() });
export const UsageLimitReason = model({ kind: z.literal('usage_limit'), resume_at: Time });
export const StepFailedReason = model({ kind: z.literal('step_failed'), step_id: StepId });
export const NodeUnavailableReason = model({ kind: z.literal('node_unavailable') });
export const NoConnectionReason = model({ kind: z.literal('no_connection') });
export const RetryingReason = model({ kind: z.literal('retrying'), resume_at: Time, error: z.string() });
export const CancellingReason = model({ kind: z.literal('cancelling') });
export const LaunchFailedReason = model({
  kind: z.literal('launch_failed'),
  step_id: StepId,
  error: z.string(),
});
export const BranchFetchFailedReason = model({
  kind: z.literal('branch_fetch_failed'),
  step_id: StepId,
  error: z.string(),
});
export const RetriesExhaustedReason = model({
  kind: z.literal('retries_exhausted'),
  step_id: StepId,
});
export const ProfileUnreadableReason = model({
  kind: z.literal('profile_unreadable'),
  error: z.string(),
});

export const RoundsCause = z.enum(['checks', 'forbidden_mention', 'conflict', 'comments']);
export type RoundsCause = z.infer<typeof RoundsCause>;
export const RoundsExhaustedReason = model({
  kind: z.literal('rounds_exhausted'),
  step_id: StepId,
  rounds: z.int().min(1),
  cause: RoundsCause.default('checks'),
});

export const WorkflowFailure = z.discriminatedUnion('kind', [
  LaunchFailedReason,
  StepFailedReason,
  BranchFetchFailedReason,
  RetriesExhaustedReason,
  RoundsExhaustedReason,
  ProfileUnreadableReason,
]);
export type WorkflowFailure = z.infer<typeof WorkflowFailure>;

export const OrchestratorRun = z
  .strictObject({
    id: Id,
    project_id: Id,
    node_id: Id,
    snapshot_id: Id,
    name: z.string(),
    current_step_id: z.string().nullable(),
    state: OrchestratorRunState,
    failure: WorkflowFailure.nullable().default(null),
    source_ref: z.string().nullable().default(null),
    created_at: Time,
    updated_at: Time,
  })
  .refine(
    ({ failure, state }) => failure === null || state === 'failed' || state === 'cancelled',
    'failure must only be set when the run failed',
  )
  .readonly();
export type OrchestratorRun = z.infer<typeof OrchestratorRun>;

export const RunReturn = model({
  run_id: Id,
  number: z.int().min(1),
  source: RoundsCause,
  commit_sha: CommitSha.nullable().default(null),
  report: z.string().nullable().default(null),
  session_id: Id,
  new_agent: z.boolean(),
  created_at: Time,
});
export type RunReturn = z.infer<typeof RunReturn>;

export interface IssueFact {
  readonly id: string;
  readonly decided: boolean;
}

export interface RunFacts {
  readonly head: string | null;
  readonly handed_over: ReadonlySet<string>;
  readonly checks_passed: ReadonlyMap<string, boolean>;
  readonly unchecked: ReadonlySet<string>;
  readonly reviewed: ReadonlySet<string>;
  readonly issues: readonly IssueFact[];
}

export interface RunQuery {
  readonly limit: number;
  readonly project_id: string | null;
  readonly before: string | null;
  readonly kind: 'session' | 'workflow' | null;
  readonly asking: boolean;
}

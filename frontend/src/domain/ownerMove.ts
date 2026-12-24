import { limitPrompt } from './limits';
import { runAgent } from './runAgents';
import type { Run, WaitingReason } from './types';

export const OWNER_MOVE_LABELS = {
  question: 'Answer',
  permission: 'Permission',
  auth: 'Sign in',
  rate_limit: 'Rate limit',
  cost_limit: 'Budget limit',
  time_limit: 'Time limit',
  round_limit: 'Round limit',
  checks_minutes: 'Checks',
  blocked: 'Unblock',
  failed: 'Read why',
  conflict: 'Fix conflict',
  review: 'Decide',
} as const satisfies Record<WaitingReason | 'failed' | 'conflict' | 'review', string>;

export interface OwnerMove {
  label: string;
  ask: string;
}

const WAITING_ASKS: Record<WaitingReason, (run: Run) => string> = {
  question: (run) => `${runAgent(run).name} asks: ${run.question ?? run.now}`,
  permission: (run) => `${runAgent(run).name} asks to run a command`,
  auth: (run) => `${runAgent(run).name} cannot go on until you sign in`,
  rate_limit: (run) => `${runAgent(run).name} hit a rate limit`,
  cost_limit: (run) => limitPrompt(run)?.summary ?? run.now,
  time_limit: (run) => run.now,
  round_limit: (run) => limitPrompt(run)?.summary ?? run.now,
  checks_minutes: (run) => limitPrompt(run)?.summary ?? run.now,
  blocked: (run) => run.now,
};

export function ownerMove(run: Run): OwnerMove | null {
  const { status, pr } = run;
  if (status.state === 'waiting_input') return { label: OWNER_MOVE_LABELS[status.reason], ask: WAITING_ASKS[status.reason](run) };
  if (status.state === 'failed') return { label: OWNER_MOVE_LABELS.failed, ask: `Failed: ${run.now}` };
  if (pr?.review !== 'awaiting_you') return null;
  if (pr.conflict) return { label: OWNER_MOVE_LABELS.conflict, ask: `Pull request #${String(pr.number)} has a merge conflict` };
  return { label: OWNER_MOVE_LABELS.review, ask: `Pull request #${String(pr.number)} waits for your review` };
}

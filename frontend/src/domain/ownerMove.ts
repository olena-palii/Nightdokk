import { limitPrompt } from './limits';
import type { Run, WaitingReason } from './types';

export const OWNER_MOVE_LABELS = {
  question: 'Answer',
  plan_approval: 'Approve plan',
  permission: 'Permission',
  auth: 'Sign in',
  rate_limit: 'Rate limit',
  cost_limit: 'Token limit',
  time_limit: 'Time limit',
  round_limit: 'Round limit',
  checks_minutes: 'Checks',
  blocked: 'Unblock',
  failed: 'Read why',
  review: 'Decide',
} as const satisfies Record<WaitingReason | 'failed' | 'review', string>;

export interface OwnerMove {
  label: string;
  ask: string;
}

const WAITING_ASKS: Record<WaitingReason, (run: Run) => string> = {
  question: (run) => `The agent asks: ${run.question ?? run.now}`,
  plan_approval: () => 'The plan waits for your approval',
  permission: () => 'The agent asks to run a command',
  auth: () => 'The agent cannot go on until you sign in',
  rate_limit: () => 'The agent hit a rate limit',
  cost_limit: (run) => limitPrompt(run)?.summary ?? run.now,
  time_limit: (run) => limitPrompt(run)?.summary ?? run.now,
  round_limit: (run) => limitPrompt(run)?.summary ?? run.now,
  checks_minutes: (run) => limitPrompt(run)?.summary ?? run.now,
  blocked: (run) => run.now,
};

export function ownerMove(run: Run): OwnerMove | null {
  const { status, pr } = run;
  if (run.archived) return null;
  if (status.state === 'waiting_input') return { label: OWNER_MOVE_LABELS[status.reason], ask: WAITING_ASKS[status.reason](run) };
  if (status.state === 'failed') return { label: OWNER_MOVE_LABELS.failed, ask: `Failed: ${run.now}` };
  if (pr?.review !== 'awaiting_you') return null;
  return { label: OWNER_MOVE_LABELS.review, ask: `Pull request #${String(pr.number)} waits for your review` };
}

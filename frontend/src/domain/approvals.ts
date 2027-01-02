import { isReadyForYou } from './attention';
import type { Decider } from './projectSetup';
import type { PullRequestSummary, Run, RunVerdict } from './types';

export interface ManagerView {
  risk?: string;
  approval?: string;
}

export type ManagerAnswer =
  { kind: 'none' } | { kind: 'leave'; reason: string } | { kind: 'approve'; reason: string } | { kind: 'send_back'; comment: string };

const EVERYTHING_CHECKED = 'every check passed and every point of Done when is proven.';
const SOMETHING_UNMET = 'every check passed, but not every point of Done when is proven.';
const SOMETHING_MISSING = 'something you asked for is missing or was not checked.';

function blocked(pr: PullRequestSummary): ManagerAnswer | null {
  if (pr.state !== 'open' || pr.unavailableReason !== null) return { kind: 'none' };
  if (pr.checks.failed > 0) return { kind: 'send_back', comment: 'Fix the failed check' };
  if (pr.conflict) return { kind: 'send_back', comment: 'Resolve the conflict with the main branch' };
  if (pr.unresolvedComments > 0) return { kind: 'send_back', comment: 'Answer the open review comments' };
  return pr.checks.pending > 0 ? { kind: 'none' } : null;
}

const unmet = ({ criteria }: Run['review']) => criteria.some(({ proof }) => !proof);

const riskOf = (review: Run['review'], { risk }: ManagerView) => risk ?? (unmet(review) ? SOMETHING_MISSING : undefined);

const reasonOf = (review: Run['review'], { approval }: ManagerView) => approval ?? (unmet(review) ? SOMETHING_UNMET : EVERYTHING_CHECKED);

export function managerAnswer(run: Pick<Run, 'pr' | 'review'>, approver: Decider, view: ManagerView = {}): ManagerAnswer {
  const { pr } = run;
  if (approver === 'you' || pr?.review !== 'awaiting_you') return { kind: 'none' };
  const stop = blocked(pr);
  if (stop) return stop;
  const risk = riskOf(run.review, view);
  if (approver === 'auto' && risk !== undefined) return { kind: 'leave', reason: risk };
  return { kind: 'approve', reason: reasonOf(run.review, view) };
}

export function standingVerdict(run: Run): RunVerdict | null {
  const { verdict } = run;
  if (!verdict) return null;
  const holds = verdict.decision === 'approved' ? run.pr?.state === 'merged' : isReadyForYou(run);
  return holds ? verdict : null;
}

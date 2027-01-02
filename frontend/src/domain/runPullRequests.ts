import type { RequestQuestion, RunPullRequest } from './orchestratorRuns';

const named = ({ judgement }: RunPullRequest) => (judgement?.checks ?? []).join(', ');

const ABOUT_CHECKS: Partial<Record<RequestQuestion, (pullRequest: RunPullRequest) => string>> = {
  broken: (pullRequest) => `These checks broke, but not because of the change: ${named(pullRequest)}. Continue without them?`,
  no_checks: () => 'GitHub started no checks. Continue without them?',
  silent: (pullRequest) => `These checks gave no answer for two hours: ${named(pullRequest)}. Continue without them?`,
};

const TO_DO: Partial<Record<RequestQuestion, string>> = {
  other_head: 'The branch on GitHub has a commit that is not from this run. Merge or close the pull request there',
  branch_moved: 'The branch on GitHub has a commit that is not from this run. Merge or close the pull request there',
  signed_out: 'GitHub needs your sign-in. Run gh auth login in a terminal, and the run continues by itself',
  no_right: 'Your GitHub sign-in may not do this',
};

export const asksAboutChecks = ({ question }: RunPullRequest) => question !== null && question in ABOUT_CHECKS;

export function requestQuestionText(pullRequest: RunPullRequest): string | null {
  const { question, message } = pullRequest;
  if (question === null) return null;
  const text = ABOUT_CHECKS[question]?.(pullRequest) ?? TO_DO[question];
  if (text === undefined) return `GitHub does not accept this run: ${message ?? question}`;
  return question === 'no_right' && message !== null ? `${text}: ${message}` : text;
}

function checksText({ judgement }: RunPullRequest): string {
  const { passed = 0, total = 0 } = judgement ?? {};
  return total === 0
    ? 'Waiting for the checks on GitHub'
    : `Waiting for the checks on GitHub: ${String(passed)} of ${String(total)} passed`;
}

const CONFLICT = 'The main branch changed in the same place, so the change does not fit anymore';

export const hasConflict = ({ judgement }: RunPullRequest) => judgement?.conflict === true;

export const isMerging = ({ merge }: RunPullRequest) => merge?.state === 'wanted' || merge?.state === 'sending';

export const approvalText = ({ merge }: RunPullRequest) => (merge?.state === 'merged' ? (merge.message ?? 'Approved by you') : null);

export const mayMerge = (pullRequest: RunPullRequest) =>
  pullRequest.question === null && !hasConflict(pullRequest) && !isMerging(pullRequest);

const lacksAnswer = ({ judgement }: RunPullRequest) =>
  judgement?.verdict === 'broken' || judgement?.verdict === 'no_checks' || judgement?.verdict === 'silent';

export function checkChoices(pullRequest: RunPullRequest, isSkipped: boolean): { skip: boolean; again: boolean } {
  const asks = asksAboutChecks(pullRequest);
  const waits = pullRequest.question === null && lacksAnswer(pullRequest) && !isMerging(pullRequest);
  return { skip: asks || (waits && !isSkipped), again: asks || waits };
}

export function readyText(pullRequest: RunPullRequest): string {
  const named = `Pull request #${String(pullRequest.number)}`;
  if (hasConflict(pullRequest)) return `${named} has a merge conflict with the main branch`;
  const { state, message } = pullRequest.merge ?? {};
  if (isMerging(pullRequest))
    return message ? `${named} is approved. GitHub does not answer now: ${message}` : `${named} is approved. Merging it now`;
  return state === 'refused' ? `${named} was not merged: ${message ?? 'GitHub gave no reason'}` : `${named} waits for your review`;
}

export function requestProgress(pullRequest: RunPullRequest): string {
  if (pullRequest.problem !== null)
    return `GitHub cannot be reached now. Continues by itself: ${pullRequest.message ?? pullRequest.problem}`;
  if (pullRequest.number === null) return 'Opening the pull request on GitHub';
  if (hasConflict(pullRequest)) return CONFLICT;
  return checksText(pullRequest);
}

export function checkCounts({ judgement }: RunPullRequest): { passed: number; failed: number; pending: number } | null {
  const { verdict, checks = [], passed = 0, total = 0 } = judgement ?? {};
  if (total === 0) return null;
  const failed = verdict === 'failed' || verdict === 'broken' ? checks.length : 0;
  return { passed, failed, pending: Math.max(0, total - passed - failed) };
}

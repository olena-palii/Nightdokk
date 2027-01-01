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

export function requestProgress(pullRequest: RunPullRequest): string {
  if (pullRequest.problem !== null)
    return `GitHub cannot be reached now. Continues by itself: ${pullRequest.message ?? pullRequest.problem}`;
  if (pullRequest.number === null) return 'Opening the pull request on GitHub';
  if (pullRequest.judgement?.verdict === 'conflict') return 'The project changed in the same place, so the change does not fit anymore';
  return checksText(pullRequest);
}

export function checkCounts({ judgement }: RunPullRequest): { passed: number; failed: number; pending: number } | null {
  const { verdict, checks = [], passed = 0, total = 0 } = judgement ?? {};
  if (total === 0) return null;
  const failed = verdict === 'failed' || verdict === 'broken' ? checks.length : 0;
  return { passed, failed, pending: Math.max(0, total - passed - failed) };
}

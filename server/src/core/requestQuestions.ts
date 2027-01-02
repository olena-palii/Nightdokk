import type { RemoteProblem, RequestQuestion, RunPullRequest, Verdict } from './pullRequests.ts';
import type { OrchestratorRunState, RunFacts } from './run.ts';

export type QuestionWithoutAnswer = 'broken' | 'no_checks' | 'silent';
type WaitsByItself = 'unreachable' | 'local_git';

export const isWithoutAnswer = (verdict: Verdict | RequestQuestion): verdict is QuestionWithoutAnswer =>
  verdict === 'broken' || verdict === 'no_checks' || verdict === 'silent';

const waitsByItself = (problem: RemoteProblem): problem is WaitsByItself => problem === 'unreachable' || problem === 'local_git';

const hasAnswer = (commit: string, { unchecked, checks_passed }: RunFacts): boolean => unchecked.has(commit) || checks_passed.has(commit);

function questionAboutChecks({ judgement, commit }: RunPullRequest, facts: RunFacts): RequestQuestion | null {
  if (judgement === null || commit !== facts.head) return null;
  const { verdict } = judgement;
  if (verdict === 'other_head') return verdict;
  const isSettled = commit !== null && hasAnswer(commit, facts);
  return !isSettled && isWithoutAnswer(verdict) ? verdict : null;
}

export function requestQuestion(request: RunPullRequest, facts: RunFacts, run: OrchestratorRunState): RequestQuestion | null {
  if (run !== 'running' && run !== 'waiting_input') return null;
  const { problem } = request;
  return problem !== null && !waitsByItself(problem) ? problem : questionAboutChecks(request, facts);
}

import { describe, expect, it } from 'vitest';
import type { RequestQuestion, RunPullRequest } from './orchestratorRuns';
import { checkCounts, requestProgress, requestQuestionText } from './runPullRequests';

const open: RunPullRequest = {
  commit: 'a'.repeat(40),
  number: 281,
  url: 'https://github.com/someone/project/pull/281',
  state: 'open',
  judgement: null,
  problem: null,
  message: null,
  question: null,
};
const judged = (verdict: string, checks: string[], passed: number, total: number) => ({
  ...open,
  judgement: { verdict, checks, passed, total },
});

describe('the pull request of a run', () => {
  it('says what the run waits for', () => {
    expect(requestProgress({ ...open, number: null })).toBe('Opening the pull request on GitHub');
    expect(requestProgress(open)).toBe('Waiting for the checks on GitHub');
    expect(requestProgress(judged('waiting', ['a', 'b', 'c'], 5, 8))).toBe('Waiting for the checks on GitHub: 5 of 8 passed');
    expect(requestProgress({ ...open, problem: 'unreachable', message: 'no answer' })).toBe(
      'GitHub cannot be reached now. Continues by itself: no answer',
    );
  });

  it.each<[RequestQuestion, string]>([
    ['broken', 'These checks broke, but not because of the change: lint, tests. Continue without them?'],
    ['silent', 'These checks gave no answer for two hours: lint, tests. Continue without them?'],
    ['no_checks', 'GitHub started no checks. Continue without them?'],
    ['signed_out', 'GitHub needs your sign-in. Run gh auth login in a terminal, and the run continues by itself'],
    ['no_right', 'Your GitHub sign-in may not do this: no scope'],
    ['refused', 'GitHub does not accept this run: no scope'],
  ])('asks about %s', (question, text) => {
    expect(requestQuestionText({ ...judged('broken', ['lint', 'tests'], 0, 2), question, message: 'no scope' })).toBe(text);
  });

  it('counts the checks, and calls none of them passed before it has', () => {
    expect(checkCounts(open)).toBeNull();
    expect(checkCounts(judged('waiting', ['a', 'b', 'c'], 5, 8))).toEqual({ passed: 5, failed: 0, pending: 3 });
    expect(checkCounts(judged('failed', ['a'], 7, 8))).toEqual({ passed: 7, failed: 1, pending: 0 });
  });
});

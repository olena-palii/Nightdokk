import { describe, expect, it } from 'vitest';
import type { RequestQuestion, RunPullRequest } from './orchestratorRuns';
import { approvalText, checkCounts, mayMerge, readyText, requestProgress, requestQuestionText } from './runPullRequests';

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

describe('a merge of a ready run', () => {
  const ready: RunPullRequest = {
    commit: 'a'.repeat(40),
    number: 7,
    url: 'https://x/7',
    state: 'open' as const,
    question: null,
    problem: null,
    message: null,
    judgement: { verdict: 'passed' },
  };
  const merging = (state: 'wanted' | 'sending' | 'refused' | 'merged', message: string | null = null) => ({
    ...ready,
    merge: { state, message },
  });

  it('can be pressed until it is on its way, and again after GitHub refused it', () => {
    expect([ready, merging('wanted'), merging('sending'), merging('refused')].map(mayMerge)).toEqual([true, false, false, true]);
    expect(mayMerge({ ...ready, judgement: { verdict: 'conflict', conflict: true } })).toBe(false);
  });

  it('says what it waits for and why it was refused', () => {
    expect(readyText(merging('wanted'))).toBe('Pull request #7 is approved. Merging it now');
    expect(readyText(merging('wanted', 'no answer'))).toBe('Pull request #7 is approved. GitHub does not answer now: no answer');
    expect(readyText(merging('refused', 'A check is missing'))).toBe('GitHub refused to merge pull request #7: A check is missing');
  });

  it('says who approved it', () => {
    expect([ready, merging('merged'), merging('merged', 'Another commit')].map(approvalText)).toEqual([
      null,
      'Approved by you',
      'Another commit',
    ]);
  });
});

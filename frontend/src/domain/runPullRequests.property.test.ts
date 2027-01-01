import fc from 'fast-check';
import { expect, it } from 'vitest';
import type { RequestQuestion, RunPullRequest } from './orchestratorRuns';
import { asksAboutChecks, checkCounts, requestProgress, requestQuestionText } from './runPullRequests';

const questions: RequestQuestion[] = [
  'broken',
  'no_checks',
  'silent',
  'other_head',
  'signed_out',
  'no_right',
  'refused',
  'branch_moved',
  'no_github',
  'elsewhere',
];
const maybe = <T>(value: fc.Arbitrary<T>) => fc.option(value, { nil: null });
const judgement = fc
  .record({
    passed: fc.nat(20),
    others: fc.uniqueArray(fc.string({ minLength: 1 }), { maxLength: 9 }),
    verdict: fc.constantFrom('waiting', 'failed'),
  })
  .map(({ passed, others, verdict }) => ({ verdict, checks: others, passed, total: passed + others.length }));
const pullRequest: fc.Arbitrary<RunPullRequest> = fc.record({
  commit: fc.constant('a'.repeat(40)),
  number: maybe(fc.nat()),
  url: fc.constant(null),
  state: fc.constantFrom(null, 'open' as const),
  judgement: maybe(judgement),
  problem: fc.constantFrom(null, 'unreachable'),
  message: maybe(fc.string({ minLength: 1 })),
  question: maybe(fc.constantFrom(...questions)),
});

it('has a text exactly when it asks, and offers to continue only when the text says so', () => {
  fc.assert(
    fc.property(pullRequest, (request) => {
      const text = requestQuestionText(request);
      expect(text === null).toBe(request.question === null);
      expect(text?.endsWith('Continue without them?') ?? false).toBe(asksAboutChecks(request));
    }),
  );
});

it('always says what it waits for, and counts every check once', () => {
  fc.assert(
    fc.property(pullRequest, (request) => {
      expect(requestProgress(request)).not.toBe('');
      const counts = checkCounts(request);
      const total = request.judgement?.total ?? 0;
      expect(counts === null ? 0 : counts.passed + counts.failed + counts.pending).toBe(total);
    }),
  );
});

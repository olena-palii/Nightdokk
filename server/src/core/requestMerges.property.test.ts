import fc from 'fast-check';
import { expect, it } from 'vitest';
import type { PullRequestReading } from './pullRequests.ts';
import { mergeStep, whyNotMerged } from './requestMerges.ts';

const COMMIT = 'a'.repeat(40);
const HOUR = 3_600_000;
const names = fc.constantFrom('tests', 'lint');
const readings: fc.Arbitrary<PullRequestReading> = fc.record({
  state: fc.constant('open' as const),
  head: fc.constantFrom(COMMIT, 'b'.repeat(40)),
  has_conflict: fc.constantFrom(true, false, null),
  checks: fc.array(
    fc.record({
      name: names,
      outcome: fc.constantFrom('passed' as const, 'failed' as const, 'broken' as const, 'pending' as const),
      url: fc.constant(null),
      may_be_required: fc.constant(true),
    }),
    { maxLength: 3 },
  ),
  all_listed: fc.boolean(),
  required: fc.uniqueArray(names),
  title: fc.constant(''),
  merged_as: fc.constant(null),
});
const waits = fc.nat({ max: 5 * HOUR });

it('only the approved commit without a conflict or a failed check is merged', () => {
  fc.assert(
    fc.property(readings, waits, fc.boolean(), (reading, waited, without_checks) => {
      if (mergeStep(reading, { commit: COMMIT, without_checks }, waited) !== 'merge') return;
      expect(reading.head).toBe(COMMIT);
      expect(reading.has_conflict).toBe(false);
      const outcomes = new Set(reading.checks.map(({ outcome }) => outcome));
      if (!without_checks) expect(outcomes).toEqual(new Set(['passed']));
      expect(outcomes).not.toContain('failed');
    }),
  );
});

it('an approval does not wait for ever for checks', () => {
  fc.assert(
    fc.property(readings, fc.boolean(), (reading, without_checks) => {
      const known = { ...reading, has_conflict: false };
      expect(mergeStep(known, { commit: COMMIT, without_checks }, 2 * HOUR)).not.toBe('wait');
    }),
  );
});

it('an approval that ends says why unless there is a conflict', () => {
  fc.assert(
    fc.property(readings, waits, fc.boolean(), (reading, waited, without_checks) => {
      if (mergeStep(reading, { commit: COMMIT, without_checks }, waited) !== 'look_again') return;
      expect(whyNotMerged(reading, COMMIT) === null).toBe(reading.has_conflict === true);
    }),
  );
});

it('each reason not to merge is named', () => {
  const check = (name: string, outcome: 'failed' | 'passed') => ({ name, outcome, url: null, may_be_required: true });
  const checks = [check('tests', 'failed'), check('lint', 'failed'), check('tests', 'failed'), check('build', 'passed')];
  const red: PullRequestReading = {
    state: 'open',
    head: COMMIT,
    has_conflict: false,
    checks,
    all_listed: true,
    required: [],
    title: '',
    merged_as: null,
  };
  expect(whyNotMerged(red, COMMIT)).toBe('These checks failed: lint, tests');
  expect(whyNotMerged(red, 'b'.repeat(40))).toBe('The branch on GitHub has another commit than the one you approved');
  expect(whyNotMerged({ ...red, checks: [] }, COMMIT)).toBe('Its checks give no answer. Check again, or continue without them');
});

it('an approval without checks still waits for the answer about a conflict', () => {
  const quiet: PullRequestReading = {
    state: 'open',
    head: COMMIT,
    has_conflict: false,
    checks: [],
    all_listed: true,
    required: [],
    title: '',
    merged_as: null,
  };
  const step = (reading: PullRequestReading, without_checks: boolean) => mergeStep(reading, { commit: COMMIT, without_checks }, HOUR);
  expect(step(quiet, true)).toBe('merge');
  expect(step(quiet, false)).toBe('look_again');
  expect(step({ ...quiet, has_conflict: null }, true)).toBe('wait');
});

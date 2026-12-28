import fc from 'fast-check';
import { expect, it } from 'vitest';
import { mergeBlocker, needsMerge, runsOfProof } from './proofs';
import type { PullRequestSummary } from './types';

it('names every run behind a proof in its order, and leaves out tickets and other words', () => {
  const run = fc.nat({ max: 999 }).map((number) => `run-${String(number)}`);
  const ticket = fc.integer({ min: 1, max: 99 }).map((number) => `GC-${String(number)}`);
  fc.assert(
    fc.property(fc.array(fc.oneof(run, ticket, fc.constant('run-routing'))), (refs) => {
      expect(runsOfProof({ refs: refs.join(', ') })).toEqual(refs.filter((ref) => /^run-\d+$/.test(ref)));
    }),
  );
});

it('merges only an open pull request that waits for the user and has no problem, and blocks every other unmerged one', () => {
  const pr: fc.Arbitrary<PullRequestSummary> = fc.record({
    number: fc.nat(),
    title: fc.constant('Change'),
    state: fc.constantFrom('draft', 'open', 'merged', 'closed'),
    checks: fc.constant({ passed: 1, failed: 0, pending: 0 }),
    review: fc.constantFrom('none', 'awaiting_you', 'approved'),
    conflict: fc.boolean(),
    unresolvedComments: fc.nat(),
    unavailableReason: fc.constantFrom(null, 'offline'),
  });
  fc.assert(
    fc.property(fc.option(pr), (item) => {
      const merged = item === null || item.review === 'approved' || item.state === 'merged';
      const ready = item?.state === 'open' && item.review === 'awaiting_you' && !item.conflict && item.unavailableReason === null;
      expect(needsMerge({ pr: item })).toBe(!merged);
      expect(mergeBlocker({ id: 'run-1', pr: item }) === null).toBe(merged || ready);
    }),
  );
});

import fc from 'fast-check';
import { expect, it } from 'vitest';
import { mergeBlocker, runsOfProof } from './proofs';
import type { Run } from './types';

it('names every run behind a proof in its order, and leaves out tickets', () => {
  const run = fc.nat({ max: 999 }).map((number) => `run-${String(number)}`);
  const ticket = fc.integer({ min: 1, max: 99 }).map((number) => `GC-${String(number)}`);
  fc.assert(
    fc.property(fc.array(fc.oneof(run, ticket)), (refs) => {
      expect(runsOfProof({ refs: refs.join(', ') })).toEqual(refs.filter((ref) => ref.startsWith('run-')));
    }),
  );
});

it('lets a run merge only when its open pull request waits for the user and has no problem', () => {
  const pr = fc.record({
    state: fc.constantFrom('open', 'closed'),
    review: fc.constantFrom('none', 'awaiting_you', 'changes_requested'),
    conflict: fc.boolean(),
    unavailableReason: fc.constantFrom(null, 'offline'),
  });
  fc.assert(
    fc.property(pr, (item) => {
      const ready = item.state === 'open' && item.review === 'awaiting_you' && !item.conflict && item.unavailableReason === null;
      expect(mergeBlocker({ id: 'run-1', pr: item } as Run) === null).toBe(ready);
    }),
  );
});

import fc from 'fast-check';
import { expect, it } from 'vitest';
import { INITIAL_RUNS } from '@/mocks/mockData';
import { isFinishedRun } from './groupComparison';
import { canCancelRun } from './runState';
import type { Run } from './types';

const [seed] = INITIAL_RUNS;
if (!seed) throw new Error('No seed run');

const run: fc.Arbitrary<Run> = fc
  .record({
    status: fc.record({ state: fc.constantFrom('completed' as const, 'failed' as const, 'cancelled' as const) }),
    stage: fc.constantFrom('implement' as const, 'review' as const),
    worktreeRemoved: fc.boolean(),
    updatedMinAgo: fc.nat(10_000),
  })
  .map((fields) => ({ ...seed, ...fields }));

it('never offers to cancel a run that has already ended', () => {
  fc.assert(
    fc.property(run, (ended) => {
      expect(isFinishedRun(ended) || ended.status.state === 'cancelled').toBe(true);
      expect(canCancelRun(ended)).toBe(false);
    }),
  );
});

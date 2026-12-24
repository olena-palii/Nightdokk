import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { PAST_RUNS } from '@/mocks/pastRuns';
import { OWNER_MOVE_LABELS, ownerMove } from './ownerMove';
import { waitingReasons, type Run } from './types';

const seed = PAST_RUNS[0] as Run;

const pullRequest = fc.option(
  fc.record({
    number: fc.nat(),
    title: fc.string(),
    state: fc.constantFrom('draft' as const, 'open' as const, 'merged' as const),
    checks: fc.record({ passed: fc.nat(), failed: fc.nat(), pending: fc.nat() }),
    review: fc.constantFrom('none' as const, 'awaiting_you' as const, 'approved' as const),
    conflict: fc.boolean(),
    unresolvedComments: fc.nat(),
    unavailableReason: fc.option(fc.string(), { nil: null }),
  }),
  { nil: null },
);

const waitingRun = fc
  .record({
    reason: fc.constantFrom(...waitingReasons),
    question: fc.option(fc.string(), { nil: null }),
    now: fc.string(),
    pr: pullRequest,
    maxRounds: fc.nat(),
  })
  .map(({ reason, ...fields }): Run => ({ ...seed, ...fields, status: { state: 'waiting_input', reason } }));

const short = (label: string) => label.length <= 13 && label.split(' ').length <= 2;

describe('owner move labels', () => {
  it('keeps every label within 13 characters and 2 words', () => {
    expect(Object.values(OWNER_MOVE_LABELS).filter((label) => !short(label))).toEqual([]);
  });

  it('gives every waiting run a label within the limit', () => {
    fc.assert(
      fc.property(waitingRun, (run) => {
        const move = ownerMove(run);
        expect(move && short(move.label)).toBe(true);
      }),
    );
  });
});

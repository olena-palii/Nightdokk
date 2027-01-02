import fc from 'fast-check';
import { expect, it } from 'vitest';
import { runPoint, runsOfProof, shownProofs } from './proofs';
import type { PullRequestSummary, Run } from './types';
import { INITIAL_RUNS } from '@/mocks/mockData';

it('names every run behind a proof in its order, and leaves out tickets and other words', () => {
  const run = fc.nat({ max: 999 }).map((number) => `run-${String(number)}`);
  const ticket = fc.integer({ min: 1, max: 99 }).map((number) => `GC-${String(number)}`);
  fc.assert(
    fc.property(fc.array(fc.oneof(run, ticket, fc.constant('run-routing'))), (refs) => {
      expect(runsOfProof({ refs: refs.join(', ') })).toEqual(refs.filter((ref) => /^run-\d+$/.test(ref)));
    }),
  );
});

const runWith = (id: number, review: PullRequestSummary['review'], proven: boolean): Run => ({
  ...(INITIAL_RUNS[0] as Run),
  id: `run-${String(id)}`,
  status: { state: 'completed' },
  pr: {
    number: id,
    title: 'Change',
    state: 'open',
    checks: { passed: 1, failed: 0, pending: 0 },
    review,
    conflict: false,
    unresolvedComments: 0,
    unavailableReason: null,
  },
  review: {
    summary: '',
    blocks: [],
    criteria: [{ text: 'Point', proof: proven ? { claim: 'Claim', evidence: { kind: 'test', name: 'name' } } : null }],
  },
});

it('takes the proof of a point from its last run, and accepts it only once that run is approved', () => {
  const seed = fc.record({ review: fc.constantFrom('awaiting_you' as const, 'approved' as const), proven: fc.boolean() });
  fc.assert(
    fc.property(
      fc.uniqueArray(fc.nat({ max: 999 }), { minLength: 1, maxLength: 5 }),
      fc.array(seed, { minLength: 5, maxLength: 5 }),
      (ids, seeds) => {
        const seedOf = (index: number) => seeds[index] as (typeof seeds)[number];
        const runs = ids.map((id, index) => runWith(id, seedOf(index).review, seedOf(index).proven));
        const last = Math.max(...ids);
        const { review, proven } = seedOf(ids.indexOf(last));
        const found = runPoint(runs, (point) => point.text === 'Point');
        expect(found?.run.id).toBe(`run-${String(last)}`);
        expect(found?.state).toBe(!proven ? 'missing' : review === 'approved' ? 'proven' : 'review');
      },
    ),
  );
});

it('shows a proof from the runs that it names only', () => {
  const proof = { id: 'proof-1', title: 'Title', refs: 'GC-1, run-1', point: 'Point' };
  const [shown] = shownProofs([proof], [runWith(1, 'awaiting_you', true), runWith(2, 'approved', true)]);
  expect([shown?.found?.run.id, shown?.state]).toEqual(['run-1', 'review']);
  expect(shownProofs([proof], [runWith(2, 'approved', true)])[0]?.state).toBe('missing');
});

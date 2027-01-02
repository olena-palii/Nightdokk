import fc from 'fast-check';
import { expect, it } from 'vitest';
import { managerAnswer } from './approvals';
import type { Decider } from './projectSetup';
import type { PullRequestSummary, Run } from './types';

const mostly = <T>(usual: T, ...others: T[]) =>
  fc.oneof({ arbitrary: fc.constant(usual), weight: 8 }, ...others.map((other) => ({ arbitrary: fc.constant(other), weight: 1 })));
const pullRequest = fc.record({
  number: fc.nat(),
  title: fc.string(),
  state: mostly<PullRequestSummary['state']>('open', 'draft', 'merged', 'closed'),
  checks: fc.record({ passed: fc.nat(3), failed: mostly(0, 1), pending: mostly(0, 1) }),
  review: mostly<PullRequestSummary['review']>('awaiting_you', 'approved', 'none'),
  conflict: mostly(false, true),
  unresolvedComments: mostly(0, 1),
  unavailableReason: mostly<string | null>(null, 'offline'),
});
const run = fc.record({
  pr: fc.option(pullRequest),
  review: fc.record({
    summary: fc.string(),
    criteria: fc.array(
      fc.record({
        text: fc.string(),
        proof: fc.option(fc.constant({ claim: 'Claim', evidence: { kind: 'test' as const, name: 'name' } })),
      }),
      { maxLength: 3 },
    ),
    blocks: fc.constant([]),
  }),
}) satisfies fc.Arbitrary<Pick<Run, 'pr' | 'review'>>;
const approver = fc.constantFrom<Decider>('you', 'auto', 'agents');
const view = fc.record({ risk: fc.string(), approval: fc.string() }, { requiredKeys: [] });

it('approves only work that the manager may approve, and leaves only work that Auto finds risky', () => {
  fc.assert(
    fc.property(run, approver, view, (candidate, position, seen) => {
      const answer = managerAnswer(candidate, position, seen);
      const { pr } = candidate;
      const waits = position !== 'you' && pr?.review === 'awaiting_you';
      if (!waits) expect(answer.kind).toBe('none');
      if (answer.kind === 'approve') {
        expect(pr).toMatchObject({
          state: 'open',
          conflict: false,
          unavailableReason: null,
          unresolvedComments: 0,
          checks: { failed: 0, pending: 0 },
        });
      }
      if (answer.kind === 'send_back') {
        expect(pr).toMatchObject({ state: 'open', unavailableReason: null });
      }
      const risky = seen.risk !== undefined || candidate.review.criteria.some(({ proof }) => !proof);
      if (answer.kind === 'leave') expect({ position, risky }).toEqual({ position: 'auto', risky: true });
      if (answer.kind === 'approve' && position === 'auto') expect(risky).toBe(false);
    }),
  );
});

it('claims that every point of Done when is proven only when it is', () => {
  fc.assert(
    fc.property(run, approver, (candidate, position) => {
      const answer = managerAnswer(candidate, position);
      if (answer.kind !== 'approve') return;
      const met = candidate.review.criteria.every((criterion) => !!criterion.proof);
      const claim = met
        ? 'every check passed and every point of Done when is proven.'
        : 'every check passed, but not every point of Done when is proven.';
      expect(answer.reason).toBe(claim);
    }),
  );
});

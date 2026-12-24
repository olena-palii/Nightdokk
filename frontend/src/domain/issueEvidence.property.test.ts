import fc from 'fast-check';
import { expect, it } from 'vitest';
import { hasEnoughEvidence, MIN_TAGGED_RUNS } from './issueEvidence';
import type { IssueAssociation } from './usageMetrics';

const cohort = fc
  .tuple(fc.nat(12), fc.nat(12))
  .map(([affected, clean]) => ({ runs: affected + clean, affected, rate: affected / Math.max(1, affected + clean) }));
const association: fc.Arbitrary<IssueAssociation> = fc.record({ tag: fc.string(), included: cohort, excluded: cohort });

it('judges the two cohorts alike, whichever side they are on', () => {
  fc.assert(
    fc.property(association, (entry) => {
      expect(hasEnoughEvidence({ ...entry, included: entry.excluded, excluded: entry.included })).toBe(hasEnoughEvidence(entry));
    }),
  );
});

it('never loses evidence when a cohort gains a run', () => {
  fc.assert(
    fc.property(association, fc.constantFrom('included' as const, 'excluded' as const), fc.boolean(), (entry, side, tagged) => {
      const before = entry[side];
      const after = { ...before, runs: before.runs + 1, affected: before.affected + (tagged ? 1 : 0) };
      if (hasEnoughEvidence(entry)) expect(hasEnoughEvidence({ ...entry, [side]: after })).toBe(true);
    }),
  );
});

it('has no evidence while either cohort is smaller than the minimum', () => {
  fc.assert(
    fc.property(association, fc.nat(MIN_TAGGED_RUNS - 1), (entry, runs) => {
      const small = { runs, affected: Math.min(runs, entry.included.affected), rate: 0 };
      expect(hasEnoughEvidence({ ...entry, included: small })).toBe(false);
    }),
  );
});

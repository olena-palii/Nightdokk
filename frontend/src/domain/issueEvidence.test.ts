import { describe, expect, it } from 'vitest';
import { hasEnoughEvidence } from './issueEvidence';
import type { IssueAssociation } from './usageMetrics';

const association = (affected: number, runs: number): IssueAssociation => ({
  tag: 'naming',
  included: { affected, runs, rate: affected / runs },
  excluded: { affected: 0, runs: 10, rate: 0 },
});

describe('hasEnoughEvidence', () => {
  it('needs three tagged runs', () => {
    expect(hasEnoughEvidence(association(2, 10))).toBe(false);
    expect(hasEnoughEvidence(association(3, 10))).toBe(true);
  });

  it('needs three runs on each side', () => {
    expect(hasEnoughEvidence(association(3, 2))).toBe(false);
  });
});

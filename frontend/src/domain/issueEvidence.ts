import type { IssueAssociation } from './usageMetrics';

export const MIN_TAGGED_RUNS = 3;

export function hasEnoughEvidence({ included, excluded }: IssueAssociation): boolean {
  return included.affected + excluded.affected >= MIN_TAGGED_RUNS && Math.min(included.runs, excluded.runs) >= MIN_TAGGED_RUNS;
}

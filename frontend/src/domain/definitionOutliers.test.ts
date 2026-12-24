import { describe, expect, it } from 'vitest';
import { spotlight } from './definitionOutliers';
import type { DefinitionUsage } from './usageMetrics';

const definition = (name: string, runs: number, errors: number): DefinitionUsage => ({
  name,
  totals: { runs, tokens: 0, events: 0, errors, reviewRejections: 0 },
  versions: [],
});

describe('spotlight', () => {
  it('names the definition whose rate is far above the usual one', () => {
    const result = spotlight([definition('a', 10, 9), definition('b', 10, 3), definition('c', 10, 2)], 'errors');
    expect(result.leader?.name).toBe('a');
    expect(result.times).toBe(3);
  });

  it('names nobody when the highest rate is close to the usual one', () => {
    expect(spotlight([definition('a', 10, 4), definition('b', 10, 3), definition('c', 10, 3)], 'errors').leader).toBeNull();
  });

  it('leaves out a definition with too few runs to judge', () => {
    const result = spotlight([definition('rare', 1, 5), definition('b', 10, 3), definition('c', 10, 3)], 'errors');
    expect(result.ranked.map((entry) => entry.name)).toEqual(['b', 'c']);
  });
});

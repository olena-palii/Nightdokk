import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { judgedDefinitions, MIN_JUDGED_RUNS, OUTLIER_RATIO, spotlight, spotlightMetrics } from './definitionOutliers';
import type { DefinitionUsage } from './usageMetrics';

const totals = fc.record({
  runs: fc.integer({ min: 1, max: 12 }),
  tokens: fc.nat(1_000_000),
  events: fc.nat(500),
  errors: fc.nat(30),
  reviewRejections: fc.nat(30),
});
const definitions: fc.Arbitrary<DefinitionUsage[]> = fc.uniqueArray(
  fc.record({ name: fc.string({ minLength: 1, maxLength: 6 }), totals, versions: fc.constant([]) }),
  { selector: (definition) => definition.name, maxLength: 8 },
);
const metric = fc.constantFrom(...spotlightMetrics);

describe('definition spotlight', () => {
  it('ranks exactly the definitions with enough runs, highest rate first', () => {
    fc.assert(
      fc.property(definitions, metric, (given, chosen) => {
        const judged = judgedDefinitions(given);
        const { ranked, usual } = spotlight(given, chosen);
        expect(judged.every((definition) => given.includes(definition) && definition.totals.runs >= MIN_JUDGED_RUNS)).toBe(true);
        expect(ranked.map((entry) => entry.name).sort()).toEqual(judged.map((definition) => definition.name).sort());
        const rates = ranked.map((entry) => entry.perRun);
        expect(rates).toEqual([...rates].sort((a, b) => b - a));
        expect(usual).toBeGreaterThanOrEqual(rates.at(-1) ?? 0);
        expect(usual).toBeLessThanOrEqual(rates[0] ?? 0);
      }),
    );
  });

  it('names a leader only when one definition stands alone far enough above the usual rate', () => {
    fc.assert(
      fc.property(definitions, metric, (given, chosen) => {
        const { leader, times, ranked, usual } = spotlight(given, chosen);
        if (!leader) {
          expect(times).toBeNull();
          return;
        }
        expect(leader).toBe(ranked[0]);
        expect(ranked.slice(1).every((entry) => entry.perRun < leader.perRun)).toBe(true);
        expect(leader.perRun).toBeGreaterThanOrEqual(OUTLIER_RATIO * usual);
        if (usual > 0) expect(times).toBeGreaterThanOrEqual(OUTLIER_RATIO - 1e-9);
        else expect(times).toBeNull();
      }),
    );
  });

  it('does not depend on the order of the definitions', () => {
    fc.assert(
      fc.property(definitions, metric, (given, chosen) => {
        expect(spotlight([...given].reverse(), chosen)).toEqual(spotlight(given, chosen));
      }),
    );
  });
});

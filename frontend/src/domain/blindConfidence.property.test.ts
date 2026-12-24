import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { chanceOfLuck, confidenceOf, type Confidence } from './blindConfidence';

const RANK: Record<Confidence, number> = { unsure: 0, likely: 1, clear: 2 };

const result = fc
  .record({ versions: fc.integer({ min: 2, max: 4 }), rounds: fc.integer({ min: 1, max: 30 }) })
  .chain(({ versions, rounds }) =>
    fc.record({ versions: fc.constant(versions), rounds: fc.constant(rounds), wins: fc.integer({ min: 0, max: rounds }) }),
  );

describe('blind test confidence', () => {
  it('never lowers confidence when the winner takes more rounds', () => {
    fc.assert(
      fc.property(result, ({ versions, rounds, wins }) => {
        fc.pre(wins < rounds);
        const before = confidenceOf(chanceOfLuck(wins, rounds, versions));
        const after = confidenceOf(chanceOfLuck(wins + 1, rounds, versions));
        expect(RANK[after]).toBeGreaterThanOrEqual(RANK[before]);
      }),
    );
  });

  it('reports a chance between 0 and 1', () => {
    fc.assert(
      fc.property(result, ({ versions, rounds, wins }) => {
        const chance = chanceOfLuck(wins, rounds, versions);
        expect(chance).toBeGreaterThanOrEqual(0);
        expect(chance).toBeLessThanOrEqual(1);
      }),
    );
  });

  it('gives the same answer for the same result', () => {
    fc.assert(
      fc.property(result, ({ versions, rounds, wins }) => {
        expect(chanceOfLuck(wins, rounds, versions)).toBe(chanceOfLuck(wins, rounds, versions));
      }),
    );
  });
});

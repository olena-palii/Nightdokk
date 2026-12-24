import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { claudeEfforts, effortLabel, effortLevels, standardEfforts } from './effort';

const level = fc.constantFrom(...effortLevels);

describe('effort', () => {
  it('gives every level a non-empty label that no other level shares', () => {
    fc.assert(
      fc.property(level, level, (a, b) => {
        expect(effortLabel(a).trim()).not.toBe('');
        expect(effortLabel(a) === effortLabel(b)).toBe(a === b);
      }),
    );
  });

  it('offers only known levels, each once, in the order of the levels', () => {
    fc.assert(
      fc.property(fc.constantFrom(claudeEfforts, standardEfforts), (efforts) => {
        expect(new Set(efforts).size).toBe(efforts.length);
        const positions = efforts.map((item) => effortLevels.indexOf(item));
        expect(positions.every((position) => position >= 0)).toBe(true);
        expect(positions).toEqual([...positions].sort((a, b) => a - b));
      }),
    );
  });
});

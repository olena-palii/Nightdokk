import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { byPriority, comparePriority, isBlocking, priorities } from './priority';

const priority = fc.constantFrom(...priorities, null);

describe('priority', () => {
  it('orders any two priorities the same way in both directions, with none last', () => {
    fc.assert(
      fc.property(priority, priority, (a, b) => {
        expect(Math.sign(comparePriority(a, b)) + Math.sign(comparePriority(b, a))).toBe(0);
        if (a !== null && b === null) expect(comparePriority(a, b)).toBeLessThan(0);
      }),
    );
  });

  it('sorts a list from the highest priority and keeps every item', () => {
    fc.assert(
      fc.property(fc.array(fc.record({ priority })), (items) => {
        const sorted = byPriority(items);
        expect(sorted).toHaveLength(items.length);
        sorted.slice(1).forEach((item, index) => {
          expect(comparePriority(sorted[index]?.priority ?? null, item.priority)).toBeLessThanOrEqual(0);
        });
      }),
    );
  });

  it('blocks on P0 and P1 only', () => {
    fc.assert(fc.property(fc.constantFrom(...priorities), (value) => isBlocking(value) === (value === 'P0' || value === 'P1')));
  });
});

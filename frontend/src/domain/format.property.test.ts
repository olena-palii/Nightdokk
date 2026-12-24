import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { formatTokens } from './format';

const amount = fc.oneof(fc.double({ min: 0, max: 2_000, noNaN: true }), fc.double({ min: 0, max: 10_000_000_000, noNaN: true }));

describe('formatTokens', () => {
  it('writes any amount as a whole number, thousands or millions, never with a long fraction', () => {
    fc.assert(
      fc.property(amount, (value) => {
        expect(formatTokens(value)).toMatch(/^(\d{1,3}|\d{1,3}k|\d+\.\d\dM)$/);
      }),
    );
  });
});

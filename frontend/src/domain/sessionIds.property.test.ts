import fc from 'fast-check';
import { expect, it } from 'vitest';
import { lastSessionNumber, sessionId } from './sessionIds';

const number = fc.integer({ min: 1, max: 1_000_000 });

it('gives the next session a number that no id in use has', () => {
  fc.assert(
    fc.property(fc.array(number), fc.array(fc.constantFrom('run-7', 'desk-7f3a', 'term-91c2')), (numbers, others) => {
      const ids = [...numbers.map(sessionId), ...others];
      const last = lastSessionNumber(ids);
      expect(ids).not.toContain(sessionId(last + 1));
      for (const taken of numbers) expect(taken).toBeLessThanOrEqual(last);
      expect(last).toBe(Math.max(0, ...numbers));
    }),
  );
});

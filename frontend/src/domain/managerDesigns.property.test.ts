import fc from 'fast-check';
import { expect, it } from 'vitest';
import { INITIAL_DESIGNS } from '@/mocks/designs';
import { designsOf } from './managerDesigns';

const names = [...new Set(INITIAL_DESIGNS.flatMap(({ manager }) => (manager === null ? [] : [manager])))];
const idsOf = (designs: ReturnType<typeof designsOf>) => designs.map(({ id }) => id).sort();
const someDesigns = fc.shuffledSubarray([...INITIAL_DESIGNS]);

it('gives every design with a manager to exactly one manager', () => {
  fc.assert(
    fc.property(someDesigns, (designs) => {
      const shared = names.flatMap((name) => idsOf(designsOf(designs, name))).sort();
      expect(shared).toEqual(idsOf(designs.filter(({ manager }) => manager !== null)));
    }),
  );
});

it('lists the designs of a manager from the oldest, in whatever order they come', () => {
  fc.assert(
    fc.property(someDesigns, fc.constantFrom(...names), (designs, name) => {
      const starts = designsOf(designs, name).map(({ versions }) => versions[0]?.at);
      expect(starts).toEqual([...starts].sort());
    }),
  );
});

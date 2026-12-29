import fc from 'fast-check';
import { expect, it } from 'vitest';
import { INITIAL_DESIGNS } from '@/mocks/designs';
import { designsOf, renameManager } from './managerDesigns';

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

it('keeps the designs of a renamed manager and changes nothing for others', () => {
  const newName = fc.string({ minLength: 1 }).filter((name) => !names.includes(name));
  fc.assert(
    fc.property(someDesigns, fc.constantFrom(...names), newName, (designs, from, to) => {
      const renamed = renameManager(designs, from, to);
      expect(idsOf(designsOf(renamed, to))).toEqual(idsOf(designsOf(designs, from)));
      expect(designsOf(renamed, from)).toEqual([]);
      expect(renameManager(renamed, to, from)).toEqual(designs);
    }),
  );
});

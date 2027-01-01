import fc from 'fast-check';
import { expect, it } from 'vitest';
import { distinctBy } from './distinct.ts';

it('the first of the same items stays and the order is kept', () => {
  const values = fc.string({ unit: fc.constantFrom('a', '"', ',', ' '), maxLength: 2 });
  fc.assert(
    fc.property(fc.array(fc.tuple(values, values)), (pairs) => {
      const items = pairs.map(([one, other], index) => ({ one, other, index }));
      const isSame = (item: (typeof items)[number], { one, other }: (typeof items)[number]): boolean =>
        item.one === one && item.other === other;
      const firsts = items.filter((item, index) => items.findIndex((known) => isSame(known, item)) === index);
      expect(distinctBy(items, ({ one, other }) => [one, other])).toEqual(firsts);
    }),
  );
});

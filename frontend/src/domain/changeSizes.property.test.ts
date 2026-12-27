import fc from 'fast-check';
import { expect, it } from 'vitest';
import { isChangeSize, withSizeToggled } from './changeSizes';

const SIZES = ['xs', 's', 'm', 'l', 'xl'] as const;
const choice = fc.shuffledSubarray([...SIZES]);

it('changes only the toggled size, from the smallest to the largest whatever the order before', () => {
  fc.assert(
    fc.property(choice, fc.constantFrom(...SIZES), (sizes, size) => {
      const next = withSizeToggled(sizes, size);
      expect(next).not.toEqual([]);
      expect(next ?? []).toEqual(SIZES.filter((name) => sizes.includes(name) !== (name === size)));
    }),
  );
});

it('knows the five sizes and nothing else', () => {
  expect(SIZES.every(isChangeSize)).toBe(true);
  fc.assert(
    fc.property(fc.anything(), (value) => {
      expect(isChangeSize(value)).toBe((SIZES as readonly unknown[]).includes(value));
    }),
  );
});

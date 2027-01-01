import fc from 'fast-check';
import { expect, it } from 'vitest';
import { countCharacters, textOf } from './text.ts';

const characters = fc.constantFrom('x', 'é', '€', '🙂', '中');

it('every character counts once, also one of two halves', () => {
  fc.assert(
    fc.property(fc.array(characters, { maxLength: 50 }), (chosen) => {
      expect(countCharacters(chosen.join(''))).toBe(chosen.length);
    }),
  );
});

it('a text is accepted from its shortest to its longest length', () => {
  fc.assert(
    fc.property(fc.array(characters, { maxLength: 12 }), (chosen) => {
      expect(textOf(2, 9).safeParse(chosen.join('')).success).toBe(chosen.length >= 2 && chosen.length <= 9);
    }),
  );
});

import fc from 'fast-check';
import { expect, it } from 'vitest';
import { isBlank, linesOf, strip } from './lines.ts';

const PYTHON_BLANKS = [9, 10, 11, 12, 13, 28, 29, 30, 31, 32, 133, 160, 5760, 8232, 8233, 8239, 8287, 12288].concat(
  Array.from({ length: 11 }, (_, index) => 8192 + index),
);
const ENDS = ['\n', '\r', '\r\n', '\v', '\f', '\x1c', '\x1d', '\x1e', '\x85', '\u2028', '\u2029'];
const words = fc.string({ unit: fc.constantFrom('a', 'ü', '😀', '\ufeff', '#'), minLength: 1 });
const blanks = fc.string({ unit: fc.constantFrom(...PYTHON_BLANKS.map((code) => String.fromCodePoint(code))) });

it('the same characters are blank as in Python', () => {
  const found = Array.from({ length: 0x3100 }, (_, code) => code).filter((code) => isBlank(String.fromCodePoint(code)));
  expect(found).toEqual(PYTHON_BLANKS.toSorted((one, other) => one - other));
});

it('only the blank characters around a text are cut', () => {
  fc.assert(
    fc.property(blanks, words, blanks, words, (before, first, between, last) => {
      expect(strip(`${before}${first}${between}${last}${before}`)).toBe(`${first}${between}${last}`);
      expect(strip(before)).toBe('');
    }),
  );
});

it('a text is split at every line end of Python', () => {
  fc.assert(
    fc.property(fc.array(words, { minLength: 1 }), fc.constantFrom(...ENDS), fc.boolean(), (lines, end, isEnded) => {
      expect(linesOf(lines.join(end) + (isEnded ? end : ''))).toEqual(lines);
      expect(linesOf(end + lines.join(end))).toEqual(['', ...lines]);
    }),
  );
  expect(linesOf('')).toEqual([]);
});

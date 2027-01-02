import { Buffer } from 'node:buffer';
import fc from 'fast-check';
import { expect, it } from 'vitest';
import { lineSplitter } from './lineSplitter.ts';

it('finds the same lines however the bytes are cut', () => {
  const line = fc.string({ unit: 'binary', maxLength: 12 }).filter((text) => !text.includes('\n'));
  fc.assert(
    fc.property(fc.array(line, { maxLength: 8 }), fc.integer({ min: 1, max: 9 }), (lines, size) => {
      const bytes = Buffer.from(lines.map((text) => `${text}\n`).join(''));
      const found: string[] = [];
      const split = lineSplitter(1000, (text) => found.push(text));
      for (let start = 0; start < bytes.length; start += size) split(bytes.subarray(start, start + size));
      expect(found).toEqual(lines);
    }),
  );
});

it('accepts a line of the longest length and refuses one byte more, before its end arrives', () => {
  const found: string[] = [];
  const split = lineSplitter(4, (text) => found.push(text));
  split(Buffer.from('її\nab'));
  split(Buffer.from('cd'));
  expect(found).toEqual(['її']);
  expect(() => split(Buffer.from('e'))).toThrow('A message is longer than 4 bytes');
});

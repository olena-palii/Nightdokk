import fc from 'fast-check';
import { expect, it } from 'vitest';
import { LogEnd } from './logEnd.ts';

const MOST = 1024 * 1024;

const endOf = (lines: readonly string[]): LogEnd => {
  const log = new LogEnd();
  for (const line of lines) log.add(line);
  return log;
};
const sizeOf = (lines: readonly string[]): number => lines.reduce((sum, { length }) => sum + length, 0);

const lengths = fc.oneof(fc.nat(50), fc.constantFrom(MOST / 2, MOST - 1, MOST, MOST + 1, MOST * 2));

it('a log of any size keeps its end, never much more than a million characters', () => {
  fc.assert(
    fc.property(fc.array(lengths, { maxLength: 12 }), (sizes) => {
      const given = sizes.map((size, index) => String.fromCharCode(97 + index).repeat(size));
      const { lines } = endOf(given.map((line) => `${line}\n`));
      const [whole, kept] = [given.join('\n'), lines.join('\n')];
      expect(whole.endsWith(kept)).toBe(true);
      expect(sizeOf(lines)).toBeLessThan(2 * MOST);
      if (sizeOf(given) < MOST) expect(kept).toBe(whole);
      else expect(sizeOf(lines)).toBeGreaterThanOrEqual(MOST);
    }),
    { examples: [[[0, MOST]], [[MOST, 3]], [[3, MOST]], [[MOST + 1, MOST + 1]]] },
  );
});

it('of many short lines the last 5000 stay', () => {
  const given = Array.from({ length: 5003 }, (_, index) => `line ${String(index)}`);
  expect(endOf(given).lines).toEqual(given.slice(3));
  expect(endOf(given.slice(3)).lines).toEqual(given.slice(3));
});

it('only the end of the line itself goes away', () => {
  expect(endOf(['$ npm ci\n', '\n', ' two \r\n', 'no end']).lines).toEqual(['$ npm ci', '', ' two \r', 'no end']);
});

import fc from 'fast-check';
import { expect, it } from 'vitest';
import { CheckSet, verdict } from './models.ts';

const exitCodes = fc.integer({ min: 0, max: 255 });
const words = fc.string({ unit: 'grapheme', minLength: 1 }).filter((word) => !/[\0\n]/.test(word));
const commandLists = fc.array(fc.array(words, { minLength: 1, maxLength: 4 }), { minLength: 1, maxLength: 5 });

function wordsOf(line: string): string[] {
  const found = line.matchAll(/(?:'[^']*'|"[^"]*"|[^\s'"])+/gu);
  return [...found].map(([word]) => word.replace(/'([^']*)'|"([^"]*)"/gu, (_, single?: string, double?: string) => single ?? double ?? ''));
}

it('a timeout is red whatever the exit code', () => {
  fc.assert(
    fc.property(exitCodes, (exitCode) => {
      expect(verdict({ exitCode, isTimedOut: true })).toBe(false);
    }),
  );
});

it('a verdict is green only for a clean exit', () => {
  fc.assert(
    fc.property(exitCodes, (exitCode) => {
      const expected = new Map([
        [0, true],
        [1, false],
      ]).get(exitCode);
      expect(verdict({ exitCode, isTimedOut: false })).toBe(expected ?? null);
    }),
    { examples: [[0], [1], [2], [137]] },
  );
});

it('a container still running has a verdict only after a timeout', () => {
  expect(verdict({ exitCode: null, isTimedOut: true })).toBe(false);
  expect(verdict({ exitCode: null, isTimedOut: false })).toBeNull();
});

it('every command gets one line that stops the set when it fails', () => {
  fc.assert(
    fc.property(commandLists, (commands) => {
      const [first, ...lines] = new CheckSet(commands).script().split('\n');
      expect(first).toBe('exec 2>&1');
      expect(lines).toHaveLength(commands.length);
      for (const [index, line] of lines.entries()) {
        const all = wordsOf(line);
        const command = commands[index] ?? [];
        expect(all.slice(0, 2)).toEqual(['printf', String.raw`%s\n`]);
        expect(all.slice(3)).toEqual(['&&', ...command, '||', 'exit', '1']);
        expect(wordsOf(all[2] ?? '')).toEqual(['$', ...command]);
      }
    }),
    { examples: [[[["it's", 'a "b"', '$HOME', 'ї', 'plain-1.2/x']]]] },
  );
});

import fc from 'fast-check';
import { expect, it } from 'vitest';
import { builtInProfile, normalizeTags, runPrompt, runTitle } from './runStart.ts';
import { countCharacters } from './text.ts';

const anyText = fc.oneof(fc.string({ unit: 'binary' }), fc.string({ unit: fc.constantFrom('a', ' ', '\n', '\t', '\u2028') }));
const tasks = anyText.filter((text) => text.trim() !== '');
const longTasks = fc.string({ unit: fc.constantFrom('a', 'b', ' ', '😀'), minLength: 81, maxLength: 200 }).map((text) => `a${text}`);
const cleanOf = (tag: string): string =>
  tag
    .split(/\s+/)
    .filter((word) => word !== '')
    .join(' ');

it('tags are clean and without duplicates', () => {
  fc.assert(
    fc.property(fc.array(anyText), (tags) => {
      const result = normalizeTags([...tags, ...tags]);
      const expected = new Set(tags.map(cleanOf));
      expected.delete('');
      expect(result).toEqual([...expected]);
      expect(normalizeTags(result)).toEqual(result);
    }),
  );
});

it('the title is one short line', () => {
  fc.assert(
    fc.property(fc.oneof(tasks, longTasks), (task) => {
      const title = runTitle(task);
      expect(title).toMatch(/^[^\n]+$/);
      expect(countCharacters(title)).toBeLessThanOrEqual(80);
    }),
  );
});

it('only a title over 80 characters is cut', () => {
  expect(runTitle('a'.repeat(80))).toBe('a'.repeat(80));
  expect(runTitle('a'.repeat(81))).toBe(`${'a'.repeat(79)}…`);
  expect(runTitle('😀'.repeat(80))).toBe('😀'.repeat(80));
  expect(runTitle('😀'.repeat(81))).toBe(`${'😀'.repeat(79)}…`);
  expect(runTitle(`\n  ${'a'.repeat(78)} bcd\nmore`)).toBe(`${'a'.repeat(78)}…`);
});

it('the task reaches the prompt unchanged', () => {
  fc.assert(
    fc.property(tasks, (task) => {
      expect(runPrompt(task).endsWith(`<task>\n${task}\n</task>\n`)).toBe(true);
    }),
  );
});

it('the agent is told to stay on its branch before it reads the task', () => {
  fc.assert(
    fc.property(tasks, (task) => {
      const instructions = runPrompt(task).slice(0, -`<task>\n${task}\n</task>\n`.length);
      expect(instructions).toContain('do not switch to another one');
      expect(instructions).toContain('do not amend, rebase or reset commits from before this session');
    }),
  );
});

it('the built in profile gets the prompt and asks for approval', () => {
  fc.assert(
    fc.property(tasks, (task) => {
      expect(builtInProfile(task)).toEqual({
        version: 2,
        name: runTitle(task),
        provider: 'claude',
        mode: 'autonomous',
        agent: 'coder',
        prompt: runPrompt(task),
        needs_approval: true,
      });
    }),
  );
});

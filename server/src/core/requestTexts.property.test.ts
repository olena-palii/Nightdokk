import fc from 'fast-check';
import { expect, it } from 'vitest';
import { bodyFrom, conflictRemark, titleFrom } from './requestTexts.ts';
import { countCharacters } from './text.ts';

const lines = fc.string({ unit: 'binary', minLength: 1, maxLength: 200 }).filter((text) => !/[\p{C}\p{Z}]/u.test(text));
const TYPES = /^(feat|fix|perf|refactor|docs|test|build|ci|chore|revert)/;

it('a title is always short and has a known type', () => {
  fc.assert(
    fc.property(fc.array(lines, { maxLength: 12 }), (subjects) => {
      const title = titleFrom(subjects);
      expect(countCharacters(title)).toBeLessThanOrEqual(100);
      expect(title).toMatch(TYPES);
      expect(title).toContain(': ');
    }),
  );
  expect(titleFrom([])).toBe('chore: update the project');
  expect(titleFrom(['😀'.repeat(93)])).toBe(`chore: ${'😀'.repeat(93)}`);
  expect(titleFrom([`${'😀'.repeat(91)}  end`])).toBe(`chore: ${'😀'.repeat(91)}…`);
});

it('the first fitting subject becomes the title', () => {
  fc.assert(
    fc.property(fc.array(lines, { maxLength: 7 }), lines, (others, text) => {
      const fitting = `fix(runs)!: ${Array.from(text).slice(0, 80).join('')}`;
      expect(titleFrom([...others.map((other) => `- ${other}`), fitting, 'feat: a later one'])).toBe(fitting);
    }),
  );
});

it('a body has at most 8 bullets and 1200 characters', () => {
  fc.assert(
    fc.property(fc.array(lines, { maxLength: 60 }), (subjects) => {
      const body = bodyFrom(subjects);
      const bullets = body.split('\n').filter((line) => line.startsWith('- '));
      expect(bullets).toHaveLength(Math.min(subjects.length, 8));
      expect(bullets.at(-1) === `- and ${String(subjects.length - 7)} more commits`).toBe(subjects.length > 7);
      expect(countCharacters(body)).toBeLessThanOrEqual(1200);
    }),
  );
});

it('a conflict names the newest base and how to take it in', () => {
  fc.assert(
    fc.property(lines, lines, (base, bundle) => {
      const remark = conflictRemark(base, bundle);
      const ref = `refs/remotes/origin/${base}`;
      expect(remark).toContain(`\n\ngit fetch ${bundle} +${ref}:${ref}\ngit merge origin/${base}\n\n`);
      expect(remark).toContain('Do not rebase, amend or reset the commits that are already there');
      const known = conflictRemark(base, null);
      expect(known).toContain(`already contains the newest ${base} that Nightdokk knows`);
      expect(known).not.toContain('git fetch');
    }),
  );
});

import fc from 'fast-check';
import { expect, it } from 'vitest';
import { create } from '../../core/model.ts';
import { NewIssue } from './models.ts';

const tag = fc.oneof(
  fc.string({ unit: 'binary', maxLength: 50 }),
  fc.string({ unit: fc.constantFrom('a', 'b', ' ', '\n'), maxLength: 50 }),
);
const tagsOf = (tags: readonly string[]) => create(NewIssue, { title: 'T', priority: 'P2', tags: [...tags] }).tags ?? [];
const cleanOf = (text: string): string =>
  text
    .split(/\s+/)
    .filter((word) => word !== '')
    .join(' ');

it('an issue keeps clean tags without duplicates', () => {
  fc.assert(
    fc.property(fc.array(tag, { maxLength: 20 }), (tags) => {
      const kept = tagsOf(tags);
      const expected = new Set(tags.map(cleanOf));
      expected.delete('');
      expect(kept).toEqual([...expected]);
      expect(tagsOf(kept)).toEqual(kept);
    }),
  );
});

it.each([
  [0, false],
  [1, true],
  [200, true],
  [201, false],
])('a title of %i characters without the blanks around it is accepted: %s', (length, isAccepted) => {
  const title = '😀'.repeat(length);
  const found = NewIssue.safeParse({ title: ` \n${title}\t `, priority: 'P2' });
  expect(found.success).toBe(isAccepted);
  expect(found.data?.title).toBe(isAccepted ? title : undefined);
});

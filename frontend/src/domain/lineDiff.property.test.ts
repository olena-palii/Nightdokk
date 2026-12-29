import fc from 'fast-check';
import { expect, it } from 'vitest';
import { diffCounts, foldUnchanged, lineDiff } from './lineDiff';

const lines = fc
  .array(fc.constantFrom('read', 'plan', 'write', 'test', ''), { maxLength: 12 })
  .filter((all) => all.length !== 1 || all[0] !== '');

it('rebuilds both texts from the diff, also when one is empty, and loses no line when folding', () => {
  fc.assert(
    fc.property(lines, lines, (before, after) => {
      const diff = lineDiff(before.join('\n'), after.join('\n'));
      const pick = (kind: 'added' | 'removed') =>
        diff.filter((line) => line.kind === 'same' || line.kind === kind).map((line) => line.text);
      expect(pick('removed')).toEqual(before);
      expect(pick('added')).toEqual(after);
      const { added, removed } = diffCounts(diff);
      expect(before.length - removed).toBe(after.length - added);
      const folded = foldUnchanged(diff).reduce((sum, row) => sum + (row.kind === 'skipped' ? row.count : 1), 0);
      expect(folded).toBe(diff.length);
    }),
  );
});

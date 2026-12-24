import { describe, expect, it } from 'vitest';
import { diffCounts, foldUnchanged, lineDiff } from './lineDiff';

const text = (...lines: string[]) => lines.join('\n');

describe('line diff', () => {
  it('marks nothing as changed for the same text', () => {
    expect(diffCounts(lineDiff(text('Read the task.', 'Run the tests.'), text('Read the task.', 'Run the tests.')))).toEqual({
      added: 0,
      removed: 0,
    });
  });

  it('marks only the line that was added at the end', () => {
    expect(lineDiff('Read the task.', text('Read the task.', 'Run the tests.'))).toEqual([
      { kind: 'same', text: 'Read the task.' },
      { kind: 'added', text: 'Run the tests.' },
    ]);
  });

  it('shows a rewritten line as one removed and one added, and keeps the lines around it', () => {
    const lines = lineDiff(text('Read the task.', 'Run the tests.', 'Report.'), text('Read the task.', 'Run every test.', 'Report.'));
    expect(lines.map((line) => line.kind)).toEqual(['same', 'removed', 'added', 'same']);
    expect(diffCounts(lines)).toEqual({ added: 1, removed: 1 });
  });

  it('folds unchanged lines that are not next to a change into one count', () => {
    const before = text('one', 'two', 'three', 'four', 'five');
    expect(foldUnchanged(lineDiff(before, text(before, 'six')))).toEqual([
      { kind: 'skipped', count: 4 },
      { kind: 'same', text: 'five' },
      { kind: 'added', text: 'six' },
    ]);
  });
});

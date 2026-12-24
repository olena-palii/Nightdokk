import { describe, expect, it } from 'vitest';
import { isLabelShown, labelBoxes, labelStep, clearOfEachOther, clearFromTheLast } from './axisLayout';

const WIDTHS = Array.from({ length: 11 }, (_, index) => 320 + 40 * index);

describe('axis label layout', () => {
  it.each([
    { columns: 14, gap: 4, label: 44 },
    { columns: 12, gap: 8, label: 46 },
    { columns: 7, gap: 4, label: 60 },
  ])('keeps $columns labels of $label px apart at every width from 320 to 720', ({ columns, gap, label }) => {
    for (const width of WIDTHS) {
      const boxes = labelBoxes(
        { width, columns, gap },
        Array.from({ length: columns }, () => label),
      );
      expect(boxes.length).toBeGreaterThan(0);
      expect(clearOfEachOther(boxes), `${String(width)}px`).toBe(true);
    }
  });

  it('always shows the latest label and shows more as the chart widens', () => {
    const shown = WIDTHS.map((width) =>
      labelBoxes(
        { width, columns: 14, gap: 4 },
        Array.from({ length: 14 }, () => 44),
      ),
    );
    shown.forEach((boxes) => expect(boxes.at(-1)?.index).toBe(13));
    const counts = shown.map((boxes) => boxes.length);
    expect(counts).toEqual([...counts].sort((a, b) => a - b));
  });

  it('shows every label when there is room and none is measured yet', () => {
    expect(labelStep({ width: 2000, columns: 14, gap: 4 }, 44)).toBe(1);
    expect(labelStep({ width: 0, columns: 14, gap: 4 }, 44)).toBe(1);
    expect(isLabelShown(0, 14, 2)).toBe(false);
    expect(isLabelShown(1, 14, 2)).toBe(true);
  });
});

describe('chart value layout', () => {
  const box = (left: number, top: number) => ({ left, right: left + 30, top, bottom: top + 16 });

  it('drops the earlier of two values that cover each other and keeps the latest', () => {
    expect(clearFromTheLast([box(0, 0), box(21, 5), box(60, 5)])).toEqual(new Set([1, 2]));
  });

  it('keeps neighbouring values that sit at different heights', () => {
    expect(clearFromTheLast([box(0, 0), box(21, 40)])).toEqual(new Set([0, 1]));
  });
});

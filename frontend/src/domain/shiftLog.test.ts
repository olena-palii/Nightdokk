import { describe, expect, it } from 'vitest';
import { cellsOf, latestShifts, MAX_CELLS } from './shiftLog';

const entry = (id: string, startedMinAgo: number) => ({ id, title: id, minutes: 10, startedMinAgo });

describe('the shift log', () => {
  it('draws at least one cell for a run that has only just started', () => {
    expect(cellsOf(0)).toBe(1);
  });

  it('stops growing at the height of the header', () => {
    expect(cellsOf(100_000)).toBe(MAX_CELLS);
  });

  it('keeps the newest runs and ends with the latest one', () => {
    const shown = latestShifts([entry('new', 1), entry('old', 300), entry('middle', 60)], 2);
    expect(shown.map(({ id }) => id)).toEqual(['middle', 'new']);
  });
});

import { describe, expect, it } from 'vitest';
import { formatMergeTime, insightBuckets, median, type MergedPullRequest } from './pullRequestInsights';

function pr(number: number, openedAt: string, mergedAt: string): MergedPullRequest {
  return { projectId: 'p', number, title: `PR ${String(number)}`, openedAt, mergedAt };
}

const PRS = [
  pr(1, '2026-12-13T08:00:00Z', '2026-12-13T10:00:00Z'),
  pr(2, '2026-12-12T00:00:00Z', '2026-12-13T12:00:00Z'),
  pr(3, '2026-12-10T09:00:00Z', '2026-12-10T13:00:00Z'),
  pr(4, '2026-11-28T09:00:00Z', '2026-11-30T09:00:00Z'),
];

describe('median', () =>
  it('takes the middle value, or the mean of the two middle ones', () => {
    expect(median([5, 1, 3])).toBe(3);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(median([])).toBeNull();
  }));

describe('insightBuckets', () => {
  it('counts merges by day, oldest first, and leaves days without merges empty', () => {
    const days = insightBuckets(PRS, 'day', '2026-12-13');
    expect(days).toHaveLength(14);
    expect(days.at(-1)).toMatchObject({ start: '2026-12-13', merged: 2, medianHours: 19 });
    expect(days.at(-2)).toMatchObject({ start: '2026-12-12', merged: 0, medianHours: null });
    expect(days.at(-4)).toMatchObject({ start: '2026-12-10', merged: 1, medianHours: 4 });
  });

  it('groups 7-day weeks that end today', () => {
    const weeks = insightBuckets(PRS, 'week', '2026-12-13');
    expect(weeks).toHaveLength(12);
    expect(weeks.at(-1)).toMatchObject({ start: '2026-12-07', end: '2026-12-13', merged: 3, medianHours: 4 });
    expect(weeks.at(-2)).toMatchObject({ start: '2026-11-30', end: '2026-12-06', merged: 1, medianHours: 48 });
  });

  it('groups calendar months, the current one up to today', () => {
    const months = insightBuckets(PRS, 'month', '2026-12-13');
    expect(months.map(({ label }) => label)).toEqual(['Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']);
    expect(months.at(-1)).toMatchObject({ start: '2026-12-01', end: '2026-12-13', merged: 3 });
    expect(months.at(-2)).toMatchObject({ start: '2026-11-01', end: '2026-11-30', merged: 1 });
  });
});

describe('formatMergeTime', () =>
  it.each([
    [0.75, '45m'],
    [6.54, '6.5h'],
    [47, '47h'],
    [55, '2.3d'],
  ])('%s hours reads %s', (hours, text) => {
    expect(formatMergeTime(hours)).toBe(text);
  }));

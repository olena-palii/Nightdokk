import { describe, expect, it } from 'vitest';
import { formatAgo, formatTokens } from './format';

describe('formatTokens', () => {
  it('rounds a fraction to a whole number', () => {
    expect(formatTokens(313.0952380952367)).toBe('313');
    expect(formatTokens(999.6)).toBe('1k');
  });

  it('never shows an amount just under a million as thousands of thousands', () => {
    expect(formatTokens(999_600)).toBe('1.00M');
    expect(formatTokens(999_500)).toBe('1.00M');
    expect(formatTokens(999_400)).toBe('999k');
  });
});

describe('formatAgo', () => {
  const HOUR = 60;
  const DAY = 24 * HOUR;
  const now = new Date(2026, 11, 30, 12).getTime();

  it.each([
    [0, 'just now'],
    [1, 'a minute ago'],
    [44, '44 minutes ago'],
    [45, 'an hour ago'],
    [89, 'an hour ago'],
    [90, '2 hours ago'],
    [18 * HOUR + 45, '19 hours ago'],
    [21 * HOUR + 29, '21 hours ago'],
    [21 * HOUR + 30, 'a day ago'],
    [35 * HOUR, 'a day ago'],
    [36 * HOUR, '2 days ago'],
    [6.5 * DAY - 1, '6 days ago'],
    [6.5 * DAY, '24 Dec'],
    [12 * DAY, '18 Dec'],
    [377 * DAY, '18 Dec 2025'],
  ])('shows %i minutes as "%s"', (minutes, text) => {
    expect(formatAgo(minutes, now)).toBe(text);
  });

  it('counts days across the new year and then shows the date with its year', () => {
    const updated = new Date(2026, 11, 31, 20).getTime();
    const shownAt = (day: number, hour: number) => {
      const time = new Date(2027, 0, day, hour).getTime();
      return formatAgo((time - updated) / 60_000, time);
    };
    expect(shownAt(1, 10)).toBe('14 hours ago');
    expect(shownAt(1, 21)).toBe('a day ago');
    expect(shownAt(5, 21)).toBe('5 days ago');
    expect(shownAt(7, 21)).toBe('31 Dec 2026');
  });
});

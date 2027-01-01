import { expect, it } from 'vitest';
import { later, Time, timeOf } from './time.ts';

it('a time keeps milliseconds and drops what is smaller', () => {
  expect(Time.parse('2026-12-11T14:30:00.123987+02:00')).toBe('2026-12-11T12:30:00.123Z');
  expect(Time.parse('2026-12-11T12:30:00Z')).toBe('2026-12-11T12:30:00.000Z');
});

it.each(['2026-12-11T12:00:00', '2026-12-11', '2026-02-30T12:00:00Z', 'now', '', '0001-01-01T00:00:00+01:00', '9999-12-31T23:59:59-01:00'])(
  'refuses %j as a time',
  (text) => {
    expect(Time.safeParse(text).success).toBe(false);
  },
);

it('no time is outside the years 1 to 9999', () => {
  const end = timeOf(new Date('9999-12-31T23:59:59.999Z'));
  expect(() => later(end, 1)).toThrow('The time is not in the years 1 to 9999');
  expect(() => timeOf(new Date(Number.NaN))).toThrow('The time is not in the years 1 to 9999');
});

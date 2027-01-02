import fc from 'fast-check';
import { expect, it } from 'vitest';
import { later, millisecondsBetween, Time, timeOf } from './time.ts';

const dates = fc.date({ min: new Date('0001-01-01T00:00:00Z'), max: new Date('9999-12-31T23:59:59.999Z'), noInvalidDate: true });
const twoDigits = (value: number): string => String(value).padStart(2, '0');

it('a time reads back as the same moment', () => {
  fc.assert(
    fc.property(dates, (date) => {
      expect(Date.parse(Time.parse(timeOf(date)))).toBe(date.getTime());
    }),
  );
});

it('times sort as text in the order of their moments', () => {
  fc.assert(
    fc.property(dates, dates, (first, second) => {
      expect(timeOf(first) < timeOf(second)).toBe(first < second);
    }),
  );
});

it('a time with an offset becomes the same moment in UTC', () => {
  fc.assert(
    fc.property(
      fc.date({ min: new Date('0002-01-01T00:00:00Z'), max: new Date('9998-12-31T00:00:00Z'), noInvalidDate: true }),
      fc.integer({ min: -14, max: 14 }),
      fc.integer({ min: 0, max: 59 }),
      (date, hours, minutes) => {
        const sign = hours < 0 ? -1 : 1;
        const offset = `${sign < 0 ? '-' : '+'}${twoDigits(Math.abs(hours))}:${twoDigits(minutes)}`;
        const local = new Date(date.getTime() + sign * (Math.abs(hours) * 60 + minutes) * 60_000).toISOString().slice(0, -1);
        expect(Time.parse(local + offset)).toBe(date.toISOString());
      },
    ),
  );
});

it('a later time is as far away as it was moved', () => {
  fc.assert(
    fc.property(
      fc.date({ min: new Date('1000-01-01T00:00:00Z'), max: new Date('3000-01-01T00:00:00Z'), noInvalidDate: true }),
      fc.integer({ min: -1e12, max: 1e12 }),
      (date, milliseconds) => {
        const start = timeOf(date);
        expect(millisecondsBetween(start, later(start, milliseconds))).toBe(milliseconds);
      },
    ),
  );
});

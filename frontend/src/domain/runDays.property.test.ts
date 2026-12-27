import fc from 'fast-check';
import { expect, it } from 'vitest';
import { byFinish, dayHeading, groupByDay, runDay } from './runDays';
import { dayBefore, TODAY } from './today';

const minutes = fc.nat(2_000_000);

it('never puts a run that finished longer ago on a later day', () => {
  fc.assert(
    fc.property(fc.array(fc.record({ updatedMinAgo: minutes }), { maxLength: 20 }), (list) => {
      const days = [...list].sort(byFinish).map(runDay);
      for (const [index, day] of days.entries()) expect(day <= (days[index - 1] ?? TODAY)).toBe(true);
    }),
  );
});

it('gives different days of the same year different headings', () => {
  fc.assert(
    fc.property(fc.nat(364), fc.nat(364), (first, second) => {
      const same = JSON.stringify(dayHeading(dayBefore(first))) === JSON.stringify(dayHeading(dayBefore(second)));
      expect(same).toBe(first === second);
    }),
  );
});

it('keeps every item once, under its own day, with the days in the order they first appear', () => {
  fc.assert(
    fc.property(fc.array(fc.nat(5), { maxLength: 20 }), (list) => {
      const groups = groupByDay(list, dayBefore);
      expect(groups.map(({ day }) => day)).toEqual([...new Set(list.map((days) => dayBefore(days)))]);
      expect(groups.flatMap(({ items }) => items).sort()).toEqual([...list].sort());
      for (const { day, items } of groups) for (const item of items) expect(dayBefore(item)).toBe(day);
    }),
  );
});

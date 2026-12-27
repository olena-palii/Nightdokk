import fc from 'fast-check';
import { expect, it } from 'vitest';
import { byFinish, dayLabel, runDay } from './runDays';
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

it('gives different days of the same year different labels', () => {
  fc.assert(
    fc.property(fc.nat(364), fc.nat(364), (first, second) => {
      expect(dayLabel(dayBefore(first)) === dayLabel(dayBefore(second))).toBe(first === second);
    }),
  );
});

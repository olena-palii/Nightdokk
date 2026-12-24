import fc from 'fast-check';
import { expect, it } from 'vitest';
import { formatMergeTime, insightBuckets, median, PERIOD_COUNT, type InsightPeriod } from './pullRequestInsights';
import { dayBefore } from './today';

const DAY_MS = 86_400_000;
const HOURS_PER_UNIT: Record<string, number> = { m: 1 / 60, h: 1, d: 24 };
const STEP_PER_UNIT: Record<string, number> = { m: 1, h: 0.1, d: 0.1 };

const moment = fc.date({ min: new Date('2025-01-01T00:00:00Z'), max: new Date('2027-12-31T23:59:59Z'), noInvalidDate: true });
const pullRequest = fc.record({ openedAt: moment, hours: fc.double({ min: 0, max: 2000, noNaN: true }) }).map(({ openedAt, hours }) => ({
  projectId: 'project',
  number: 1,
  title: 'Change',
  openedAt: openedAt.toISOString(),
  mergedAt: new Date(openedAt.getTime() + hours * 3_600_000).toISOString(),
}));
const today = moment.map((date) => date.toISOString().slice(0, 10));
const period = fc.constantFrom<InsightPeriod[]>('day', 'week', 'month');

it('takes a median that has at least half of the values on each side', () => {
  fc.assert(
    fc.property(fc.array(fc.double({ min: -1e6, max: 1e6, noNaN: true }), { minLength: 1 }), (values) => {
      const middle = median(values);
      expect(middle).not.toBeNull();
      expect(values.filter((value) => value <= (middle ?? 0)).length).toBeGreaterThanOrEqual(values.length / 2);
      expect(values.filter((value) => value >= (middle ?? 0)).length).toBeGreaterThanOrEqual(values.length / 2);
      expect(median([...values].reverse()) === middle).toBe(true);
    }),
    { examples: [[[5e-324, 0, -0]]] },
  );
});

it('splits the time up to today into adjoining periods that count each merge once', () => {
  fc.assert(
    fc.property(fc.array(pullRequest, { maxLength: 30 }), period, today, (prs, size, last) => {
      const buckets = insightBuckets(prs, size, last);
      expect(buckets).toHaveLength(PERIOD_COUNT[size]);
      expect(buckets.at(-1)?.end).toBe(last);
      for (const [index, bucket] of buckets.entries()) {
        expect(bucket.start <= bucket.end).toBe(true);
        expect(bucket.medianHours === null).toBe(bucket.merged === 0);
        const previous = buckets[index - 1];
        if (previous) expect(bucket.start).toBe(dayBefore(-1, previous.end));
      }
      const first = buckets[0]?.start ?? last;
      const covered = prs.filter((pr) => pr.mergedAt.slice(0, 10) >= first && pr.mergedAt.slice(0, 10) <= last);
      expect(buckets.reduce((sum, bucket) => sum + bucket.merged, 0)).toBe(covered.length);
    }),
  );
});

it('writes a merge time that stays within rounding of the real one', () => {
  fc.assert(
    fc.property(fc.double({ min: 0, max: (400 * DAY_MS) / 3_600_000, noNaN: true }), (hours) => {
      const written = formatMergeTime(hours);
      expect(written).toMatch(/^\d+(\.\d)?[mhd]$/);
      const unit = written.slice(-1);
      const scale = HOURS_PER_UNIT[unit] ?? Number.NaN;
      const tolerance = ((STEP_PER_UNIT[unit] ?? Number.NaN) * scale) / 2;
      expect(Math.abs(Number(written.slice(0, -1)) * scale - hours)).toBeLessThanOrEqual(tolerance + 1e-9);
    }),
  );
});

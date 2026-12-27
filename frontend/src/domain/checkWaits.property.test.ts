import fc from 'fast-check';
import { expect, it } from 'vitest';
import { projectWaits, pullRequestWaits, type CheckWait } from './checkWaits';

const AREAS = ['ui', 'backend', 'data', 'infra', 'docs'] as const;
const waits = fc.array(
  fc.record<CheckWait>({
    projectId: fc.constantFrom('a', 'b'),
    pullRequest: fc.integer({ min: 1, max: 6 }),
    pushedAt: fc.integer({ min: 7, max: 13 }).map((day) => `2026-12-${String(day).padStart(2, '0')}T10:00:00Z`),
    areas: fc.subarray([...AREAS], { minLength: 1 }),
    minutes: fc.integer({ min: 0, max: 90 }),
  }),
  { maxLength: 40 },
);

it('counts every recent push once in each area it touches, longest average first', () => {
  fc.assert(
    fc.property(waits, (all) => {
      for (const { projectId, areas } of projectWaits(all, 7)) {
        const own = all.filter((wait) => wait.projectId === projectId);
        for (const { area, pushes, minutes, tooLong } of areas) {
          const times = own.filter((wait) => wait.areas.includes(area)).map((wait) => wait.minutes);
          expect(pushes).toBe(times.length);
          expect(minutes).toBeGreaterThanOrEqual(Math.min(...times));
          expect(minutes).toBeLessThanOrEqual(Math.max(...times));
          expect(tooLong).toBe(minutes >= 10);
        }
        const averages = areas.map(({ minutes }) => minutes);
        expect(averages).toEqual([...averages].sort((a, b) => b - a));
        expect(new Set(areas.map(({ area }) => area))).toEqual(new Set(own.flatMap((wait) => wait.areas)));
      }
      expect(new Set(projectWaits(all, 7).map(({ projectId }) => projectId))).toEqual(new Set(all.map(({ projectId }) => projectId)));
    }),
  );
});

it('gives each pull request of a project one bar, and an area keeps exactly those that touch it', () => {
  fc.assert(
    fc.property(waits, fc.constantFrom(...AREAS), (all, area) => {
      const bars = pullRequestWaits(all, 'a', null);
      const own = all.filter(({ projectId }) => projectId === 'a');
      expect(bars.reduce((sum, { pushes }) => sum + pushes, 0)).toBe(own.length);
      expect(new Set(bars.map(({ pullRequest }) => pullRequest)).size).toBe(bars.length);
      expect(bars.every(({ value, longest }) => value <= longest)).toBe(true);
      expect(pullRequestWaits(all, 'a', area)).toEqual(bars.filter(({ areas }) => areas.includes(area)));
    }),
  );
});

import { describe, expect, it } from 'vitest';
import { projectWaits, pullRequestWaits, type CheckWait } from './checkWaits';
import type { ProjectArea } from './projectAreas';

const wait = (day: string, minutes: number, areas: ProjectArea[], projectId = 'p'): CheckWait => ({
  projectId,
  pullRequest: 1,
  pushedAt: `${day}T10:00:00Z`,
  areas,
  minutes,
});

describe('projectWaits', () => {
  it('averages the last 7 days by area, longest first, and counts a push in every area it touches', () => {
    const waits = [
      wait('2026-12-13', 4, ['backend']),
      wait('2026-12-12', 14, ['ui', 'backend']),
      wait('2026-12-11', 18, ['ui']),
      wait('2026-12-07', 13, ['ui']),
      wait('2026-12-06', 90, ['ui']),
    ];
    expect(projectWaits(waits, 7)).toEqual([
      {
        projectId: 'p',
        areas: [
          { area: 'ui', pushes: 3, minutes: 15, change: null, tooLong: true },
          { area: 'backend', pushes: 2, minutes: 9, change: null, tooLong: false },
        ],
      },
    ]);
  });

  it('compares an area with the 7 days before in the same project only', () => {
    const waits = [
      ...['2026-12-07', '2026-12-08', '2026-12-09'].map((day) => wait(day, 9, ['ui'])),
      ...['2026-11-30', '2026-12-01', '2026-12-06'].map((day) => wait(day, 5, ['ui'])),
      wait('2026-12-02', 60, ['ui'], 'other'),
    ];
    expect(projectWaits(waits, 7)).toEqual([{ projectId: 'p', areas: [{ area: 'ui', pushes: 3, minutes: 9, change: 4, tooLong: false }] }]);
  });

  it('calls an area too long from 10 minutes', () => {
    const [project] = projectWaits([wait('2026-12-13', 10, ['ui']), wait('2026-12-13', 9, ['data'])], 7);
    expect(project?.areas.map(({ area, tooLong }) => [area, tooLong])).toEqual([
      ['ui', true],
      ['data', false],
    ]);
  });

  it('takes as many days as it is told', () => {
    const waits = [
      wait('2026-12-13', 4, ['ui']),
      wait('2026-12-12', 8, ['ui']),
      wait('2026-11-14', 30, ['ui']),
      wait('2026-11-13', 90, ['ui']),
    ];
    expect([1, 7, 30].map((days) => projectWaits(waits, days)[0]?.areas[0]?.minutes)).toEqual([4, 6, 14]);
  });
});

describe('pullRequestWaits', () => {
  const waits = [
    { ...wait('2026-12-05', 30, ['ui']), pullRequest: 8 },
    { ...wait('2026-12-01', 4, ['ui']), pullRequest: 7 },
    { ...wait('2026-12-03', 10, ['ui', 'data']), pullRequest: 7 },
    { ...wait('2026-12-04', 5, ['backend']), pullRequest: 9 },
    { ...wait('2026-12-06', 50, ['ui'], 'other'), pullRequest: 7 },
  ];

  it('joins the pushes of a pull request of one project, oldest first', () => {
    const bars = pullRequestWaits(waits, 'p', null);
    expect(bars.map(({ pullRequest }) => pullRequest)).toEqual([7, 9, 8]);
    expect(bars[0]).toMatchObject({ pushes: 2, value: 7, longest: 10, areas: ['ui', 'data'], pushedAt: '2026-12-03T10:00:00Z' });
  });

  it('keeps the pull requests that touch the chosen area', () => {
    expect(pullRequestWaits(waits, 'p', 'ui').map(({ pullRequest }) => pullRequest)).toEqual([7, 8]);
  });
});

import type { CheckWait } from '@/domain/checkWaits';
import type { ProjectArea } from '@/domain/projectAreas';
import { dayBefore } from '@/domain/today';
import { seeded } from './pullRequestData';

const DAYS = 60;
const HOUR_MS = 3_600_000;
const SLOWER_FOR_DAYS = 7;
const SLOW_EVERY = 23;

interface AreaTime {
  areas: readonly ProjectArea[];
  now: number;
  before: number;
}

const PROJECTS: readonly { projectId: string; firstNumber: number; times: readonly AreaTime[] }[] = [
  {
    projectId: 'nightdokk',
    firstNumber: 420,
    times: [
      { areas: ['ui'], now: 14, before: 9 },
      { areas: ['backend'], now: 6, before: 6 },
      { areas: ['backend', 'data'], now: 8, before: 7 },
      { areas: ['docs'], now: 2, before: 2 },
    ],
  },
  {
    projectId: 'grand-capital',
    firstNumber: 960,
    times: [
      { areas: ['backend'], now: 21, before: 17 },
      { areas: ['ui'], now: 7, before: 9 },
      { areas: ['infra'], now: 12, before: 12 },
    ],
  },
  {
    projectId: 'orbit-audio',
    firstNumber: 210,
    times: [
      { areas: ['ui'], now: 5, before: 5 },
      { areas: ['backend'], now: 8, before: 11 },
    ],
  },
];

function waitsOf({ projectId, firstNumber, times }: (typeof PROJECTS)[number], seed: number): CheckWait[] {
  const random = seeded(seed);
  const pullRequests = Array.from({ length: DAYS }, (_, index) => DAYS - 1 - index).flatMap((back) =>
    times.filter(() => random() < 0.45).map((time) => ({ ...time, back })),
  );
  return pullRequests.flatMap(({ areas, now, before, back }, index) => {
    const usual = back < SLOWER_FOR_DAYS ? now : before;
    return Array.from({ length: 1 + Math.floor(random() * 3) }, (_, push) => ({
      projectId,
      pullRequest: firstNumber + index,
      pushedAt: new Date(Date.parse(`${dayBefore(back)}T08:00:00Z`) + index * 60_000 + push * HOUR_MS).toISOString(),
      areas,
      minutes: Math.round(usual * (0.8 + random() * 0.4) * (index % SLOW_EVERY === SLOW_EVERY - 1 ? 2 : 1)),
    }));
  });
}

export const CHECK_WAITS: readonly CheckWait[] = PROJECTS.flatMap((project, index) => waitsOf(project, 11 + index * 17));

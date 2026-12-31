import { describe, expect, it } from 'vitest';
import { PAST_RUNS } from '@/mocks/pastRuns';
import { PAST_SEEDS } from '@/mocks/pastRunSeeds';
import { byFinish, dayHeading, recentRuns, runDay } from './runDays';

describe('the day a run finished', () => {
  it('is today for a run finished less than a day ago and the day before after that', () => {
    expect([0, 1439, 1440].map((updatedMinAgo) => dayHeading(runDay({ updatedMinAgo })).name)).toEqual(['Today', 'Today', 'Yesterday']);
  });

  it('is today or yesterday counted from the day it is given', () => {
    expect(['2027-03-01', '2027-02-28', '2027-02-27'].map((day) => dayHeading(day, '2027-03-01').name)).toEqual([
      'Today',
      'Yesterday',
      'Saturday',
    ]);
  });

  it('keeps the runs of the last days, today included', () => {
    const runs = [0, 1439, 1440, 10_079, 10_080].map((updatedMinAgo) => ({ updatedMinAgo }));
    expect(recentRuns(runs, 1).map((run) => run.updatedMinAgo)).toEqual([0, 1439]);
    expect(recentRuns(runs, 7).map((run) => run.updatedMinAgo)).toEqual([0, 1439, 1440, 10_079]);
  });

  it('orders the finished runs of the seed data by date and time, newest first', () => {
    const finish = new Map(PAST_SEEDS.map((seed) => [seed.id, `${seed.date} ${seed.time}`]));
    const ordered = [...PAST_RUNS].sort(byFinish).map((run) => finish.get(run.id) ?? '');
    expect(ordered).toEqual([...ordered].sort().reverse());
    expect(PAST_RUNS.map((run) => runDay(run))).toEqual(PAST_SEEDS.map((seed) => seed.date));
  });
});

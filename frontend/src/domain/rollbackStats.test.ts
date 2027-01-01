import { expect, it } from 'vitest';
import type { HistoryEntry } from './history';
import type { Rollback } from './rollback';
import { changeOutcomes, latestRollbacks, mergedWithin, periodRollbacks, profileRollbacks } from './rollbackStats';

const change = (id: string, date: string, over: Partial<HistoryEntry> = {}): HistoryEntry => ({
  id,
  projectId: 'nightdokk',
  date,
  time: '10:00',
  kind: 'merged',
  title: id,
  runId: id,
  profile: 'Standard',
  contributions: [],
  ...over,
});

const rollback = (id: string, target: string, date: string): Rollback => ({
  id,
  projectId: 'nightdokk',
  date,
  time: '12:00',
  target,
  by: 'you',
  reason: '',
});

const entries = [
  change('a', '2026-12-01'),
  change('b', '2026-12-02'),
  change('c', '2026-12-03'),
  change('d', '2026-12-04'),
  change('e', '2026-12-05', { profile: 'Low cost' }),
  change('ready', '2026-12-05', { kind: 'ready' }),
  change('other', '2026-12-05', { projectId: 'orbit-audio' }),
];

it('counts merged Nightdokk changes only, and a change that was brought back as good', () => {
  const rollbacks = [rollback('r1', 'a', '2026-12-04'), rollback('r2', 'b', '2026-12-05'), rollback('r3', 'r2', '2026-12-06')];
  const outcomes = changeOutcomes(entries, rollbacks);
  expect(periodRollbacks(outcomes)).toEqual({ merged: 5, rolledBack: 1, sharePct: 20, daysUntil: 3 });
  expect(latestRollbacks(outcomes, rollbacks).map(({ entry }) => entry.id)).toEqual(['a']);
});

it('gives no share below 5 changes', () => {
  const outcomes = changeOutcomes(entries, [rollback('r1', 'e', '2026-12-05')]);
  expect(profileRollbacks(outcomes)).toEqual([
    { profile: 'Standard', stays: 4, rolledBack: 0, sharePct: null },
    { profile: 'Low cost', stays: 0, rolledBack: 1, sharePct: null },
  ]);
});

it('takes a change in the days it was merged, not when it was rolled back', () => {
  const outcomes = changeOutcomes(entries, [rollback('r1', 'a', '2026-12-13')]);
  expect(mergedWithin(outcomes, 2, '2026-12-02').map(({ entry }) => entry.id)).toEqual(['a', 'b']);
});

it('lists the newest rollback first, also among rollbacks of the same minute', () => {
  const rollbacks = [rollback('old', 'a', '2026-12-04'), rollback('first', 'b', '2026-12-06'), rollback('second', 'c', '2026-12-06')];
  expect(latestRollbacks(changeOutcomes(entries, rollbacks), rollbacks).map(({ rollback: { id } }) => id)).toEqual([
    'second',
    'first',
    'old',
  ]);
});

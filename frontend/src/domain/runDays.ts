import { dayBefore } from './today';
import type { Run } from './types';

const MINUTES_PER_DAY = 1440;

export function runDay(run: Pick<Run, 'updatedMinAgo'>): string {
  return dayBefore(Math.floor(run.updatedMinAgo / MINUTES_PER_DAY));
}

export function recentRuns<T extends Pick<Run, 'updatedMinAgo'>>(runs: readonly T[], days: number): T[] {
  return runs.filter((run) => runDay(run) > dayBefore(days));
}

export const byFinish = (a: Pick<Run, 'updatedMinAgo'>, b: Pick<Run, 'updatedMinAgo'>) => a.updatedMinAgo - b.updatedMinAgo;

export function dayLabel(day: string): string {
  if (day === dayBefore(0)) return 'Today';
  if (day === dayBefore(1)) return 'Yesterday';
  return new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
}

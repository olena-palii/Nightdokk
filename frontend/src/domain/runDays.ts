import { dayBefore, dayOf, TODAY } from './today';
import type { Run } from './types';

const MINUTES_PER_DAY = 1440;

export function runDay(run: Pick<Run, 'updatedMinAgo'>): string {
  return dayBefore(Math.floor(run.updatedMinAgo / MINUTES_PER_DAY));
}

export function recentRuns<T extends Pick<Run, 'updatedMinAgo'>>(runs: readonly T[], days: number): T[] {
  return runs.filter((run) => runDay(run) > dayBefore(days));
}

export const byFinish = (a: Pick<Run, 'updatedMinAgo'>, b: Pick<Run, 'updatedMinAgo'>) => a.updatedMinAgo - b.updatedMinAgo;

export function groupByDay<T>(items: readonly T[], dayOf: (item: T) => string): { day: string; items: readonly T[] }[] {
  return [...new Set(items.map((item) => dayOf(item)))].map((day) => ({ day, items: items.filter((item) => dayOf(item) === day) }));
}

function weekday(day: string, today: string): string {
  if (day === today) return 'Today';
  if (day === dayBefore(1, today)) return 'Yesterday';
  return new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' });
}

export function dayHeading(day: string, today = TODAY): { name: string; date: string } {
  const date = new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  return { name: weekday(day, today), date };
}

export function periodLabel(from: string, to: string): string {
  const [first, last] = [dayHeading(dayOf(from)).date, dayHeading(dayOf(to)).date];
  return first === last ? first : `${first} – ${last}`;
}

export function finishClock({ updatedMinAgo }: Pick<Run, 'updatedMinAgo'>): string {
  const minute = MINUTES_PER_DAY - 1 - (updatedMinAgo % MINUTES_PER_DAY);
  return [Math.floor(minute / 60), minute % 60].map((part) => String(part).padStart(2, '0')).join(':');
}

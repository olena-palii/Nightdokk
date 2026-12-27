import { dayBefore } from '@/domain/today';
import { runDay } from '@/domain/runDays';
import type { Run } from '@/domain/types';

const MINUTES_PER_DAY = 1440;

export interface RunDayGroup {
  day: string;
  runs: readonly Run[];
}

export function groupByDay(runs: readonly Run[]): RunDayGroup[] {
  return [...new Set(runs.map(runDay))].map((day) => ({ day, runs: runs.filter((run) => runDay(run) === day) }));
}

function weekday(day: string): string {
  if (day === dayBefore(0)) return 'Today';
  if (day === dayBefore(1)) return 'Yesterday';
  return new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' });
}

export function dayHeading(day: string): { name: string; date: string } {
  const date = new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  return { name: weekday(day), date };
}

export function finishClock({ updatedMinAgo }: Pick<Run, 'updatedMinAgo'>): string {
  const minute = MINUTES_PER_DAY - 1 - (updatedMinAgo % MINUTES_PER_DAY);
  return [Math.floor(minute / 60), minute % 60].map((part) => String(part).padStart(2, '0')).join(':');
}

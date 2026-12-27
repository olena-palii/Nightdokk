import { TODAY } from './today';

export interface MergedPullRequest {
  projectId: string;
  number: number;
  title: string;
  openedAt: string;
  mergedAt: string;
}

export type InsightPeriod = 'day' | 'week' | 'month';

export const PERIOD_COUNT: Record<InsightPeriod, number> = { day: 14, week: 12, month: 6 };

export const PERIOD_DAYS: Record<InsightPeriod, number> = { day: 1, week: 7, month: 30 };

export interface InsightBucket {
  start: string;
  end: string;
  label: string;
  merged: number;
  medianHours: number | null;
}

const DAY_MS = 86_400_000;
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const dayMs = (date: string) => Date.parse(`${date}T00:00:00Z`);
const shortDay = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const shortMonth = new Intl.DateTimeFormat('en-US', { month: 'short', timeZone: 'UTC' });

export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? (sorted[middle] ?? null) : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}

export const hoursToMerge = (pr: MergedPullRequest) => (Date.parse(pr.mergedAt) - Date.parse(pr.openedAt)) / 3_600_000;

export type PeriodRange = Pick<InsightBucket, 'start' | 'end' | 'label'>;

export function periodRanges(period: InsightPeriod, today: string = TODAY): PeriodRange[] {
  const count = PERIOD_COUNT[period];
  const end = dayMs(today);
  return Array.from({ length: count }, (_, index) => {
    const back = count - index - 1;
    if (period === 'month') {
      const date = new Date(end);
      const first = Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - back, 1);
      const last = Math.min(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - back + 1, 0), end);
      return { start: isoDay(first), end: isoDay(last), label: shortMonth.format(first) };
    }
    const span = period === 'week' ? 7 : 1;
    const last = end - back * span * DAY_MS;
    return { start: isoDay(last - (span - 1) * DAY_MS), end: isoDay(last), label: shortDay.format(last) };
  });
}

export function insightBuckets(prs: readonly MergedPullRequest[], period: InsightPeriod, today: string = TODAY): InsightBucket[] {
  return periodRanges(period, today).map((range) => {
    const inRange = prs.filter((pr) => {
      const day = pr.mergedAt.slice(0, 10);
      return day >= range.start && day <= range.end;
    });
    return { ...range, merged: inRange.length, medianHours: median(inRange.map(hoursToMerge)) };
  });
}

export function formatMergeTime(hours: number): string {
  if (hours < 1) return `${String(Math.round(hours * 60))}m`;
  const round = (value: number) => String(Math.round(value * 10) / 10);
  return hours < 48 ? `${round(hours)}h` : `${round(hours / 24)}d`;
}

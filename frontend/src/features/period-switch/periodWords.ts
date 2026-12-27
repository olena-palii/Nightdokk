import type { InsightPeriod } from '@/domain/pullRequestInsights';

export const PERIOD_WORDS: Record<InsightPeriod, { now: string; before: string }> = {
  day: { now: 'today', before: 'yesterday' },
  week: { now: 'in the last 7 days', before: 'the 7 before' },
  month: { now: 'in the last 30 days', before: 'the 30 before' },
};

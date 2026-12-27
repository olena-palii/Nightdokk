import type { InsightPeriod } from '@/domain/pullRequestInsights';

export type FindingsPeriod = InsightPeriod | 'quarter' | 'year';

export interface OverviewPeriods {
  trend: InsightPeriod;
  findings: FindingsPeriod;
  ends: InsightPeriod;
  returns: InsightPeriod;
  waits: InsightPeriod;
  merges: InsightPeriod;
}

export const samePeriod = (period: InsightPeriod): OverviewPeriods => ({
  trend: period,
  findings: period,
  ends: period,
  returns: period,
  waits: period,
  merges: period,
});

export function commonPeriod({ trend, ...others }: OverviewPeriods): InsightPeriod | null {
  return Object.values(others).every((period) => period === trend) ? trend : null;
}

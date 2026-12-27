import type { InsightPeriod } from '@/domain/pullRequestInsights';
import { PeriodSwitch } from './PeriodSwitch';

export interface PeriodProps {
  period: InsightPeriod;
  onPeriodChange: (period: InsightPeriod) => void;
}

export function PeriodHeading({ title, period, onPeriodChange }: PeriodProps & { title: string }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-style-heading">{title}</h2>
      <PeriodSwitch label={`Period of “${title}”`} value={period} onChange={onPeriodChange} />
    </div>
  );
}

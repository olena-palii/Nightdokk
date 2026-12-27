import type { InsightPeriod } from '@/domain/pullRequestInsights';
import { ChoiceChips } from '@/features/review-cost-parts/ChoiceChips';

const PERIODS: readonly { value: InsightPeriod; label: string }[] = [
  { value: 'day', label: 'Day' },
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
];

export interface PeriodSwitchProps {
  label: string;
  value: InsightPeriod | null;
  onChange: (period: InsightPeriod) => void;
}

export function PeriodSwitch({ label, value, onChange }: PeriodSwitchProps) {
  return <ChoiceChips label={label} options={PERIODS} value={value} onChange={onChange} />;
}

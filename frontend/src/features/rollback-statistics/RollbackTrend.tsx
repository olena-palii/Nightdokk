import { PERIOD_DAYS, type InsightPeriod } from '@/domain/pullRequestInsights';
import { mergedWithin, periodRollbacks, type ChangeOutcome, type PeriodRollbacks } from '@/domain/rollbackStats';
import { dayBefore } from '@/domain/today';
import { count } from '@/domain/usageMetrics';
import { PeriodHeading, type PeriodProps } from '@/features/period-switch/PeriodHeading';
import { PERIOD_WORDS } from '@/features/period-switch/periodWords';
import { TrendCard, type Trend } from '@/features/period-trend/TrendCard';
import { Panel } from '@/ui';

const EARLIER: Record<InsightPeriod, string> = { day: 'yesterday', week: 'in the 7 days before', month: 'in the 30 days before' };

interface Card {
  question: string;
  value: (period: PeriodRollbacks, shares: boolean) => number | null;
  unit?: (shares: boolean) => string;
  better: 'up' | 'down';
  change: (amount: number, trend: Trend) => string;
  missing: string;
}

const CARDS: readonly Card[] = [
  {
    question: 'Rolled back',
    value: (period, shares) => (shares ? period.sharePct : period.rolledBack),
    unit: (shares) => (shares ? '%' : ''),
    better: 'down',
    change: (amount, trend) => `${count(amount, 'point')} ${trend}`,
    missing: 'nothing to compare with',
  },
  {
    question: 'Days until the rollback',
    value: (period) => period.daysUntil,
    better: 'down',
    change: (amount, trend) => `${count(amount, 'day')} ${trend}`,
    missing: 'nothing to compare with',
  },
  {
    question: 'Changes that stay',
    value: (period) => period.merged - period.rolledBack,
    better: 'up',
    change: (amount, trend) => `${String(amount)} ${trend === 'better' ? 'more' : 'fewer'}`,
    missing: 'nothing to compare with',
  },
];

function trendOf(now: number | null, before: number | null, better: Card['better']): Trend {
  if (now === null || before === null || now === before) return 'same';
  return now > before === (better === 'up') ? 'better' : 'worse';
}

export function RollbackTrend({ outcomes, period, onPeriodChange }: PeriodProps & { outcomes: readonly ChangeOutcome[] }) {
  const days = PERIOD_DAYS[period];
  const now = periodRollbacks(mergedWithin(outcomes, days));
  const before = periodRollbacks(mergedWithin(outcomes, days, dayBefore(days)));
  const shares = now.sharePct !== null && before.sharePct !== null;
  return (
    <Panel padding="md" className="space-y-3">
      <PeriodHeading title="How many changes are rolled back?" period={period} onPeriodChange={onPeriodChange} />
      <p className="text-style-caption">
        {count(now.merged, 'change')} merged {PERIOD_WORDS[period].now}, {before.merged} {EARLIER[period]}
      </p>
      <dl className="grid grid-cols-1 gap-3 @lg:grid-cols-3">
        {CARDS.map((card) => {
          const values = [card.value(now, shares), before.merged === 0 ? null : card.value(before, shares)] as const;
          const counts = card.question === 'Rolled back' && !shares && before.merged > 0;
          const trend = counts ? 'same' : trendOf(...values, card.better);
          const [latest, earlier] = values;
          const verdict = counts
            ? 'too few changes for a share'
            : latest === null || earlier === null
              ? card.missing
              : trend === 'same'
                ? 'about the same'
                : card.change(Math.abs(latest - earlier), trend);
          return (
            <TrendCard
              key={card.question}
              question={card.question}
              now={latest}
              before={earlier}
              format={String}
              unit={card.unit?.(shares)}
              trend={trend}
              verdict={verdict}
            />
          );
        })}
      </dl>
    </Panel>
  );
}

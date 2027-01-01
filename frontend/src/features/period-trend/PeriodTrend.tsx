import { periodTrend, type EfficiencyMetrics } from '@/domain/efficiency';
import { formatTokens } from '@/domain/format';
import { PERIOD_DAYS, type InsightPeriod } from '@/domain/pullRequestInsights';
import type { Run } from '@/domain/types';
import { count } from '@/domain/usageMetrics';
import { PERIOD_WORDS } from '@/features/period-switch/periodWords';
import { PeriodHeading, type PeriodProps } from '@/features/period-switch/PeriodHeading';
import { Panel } from '@/ui';
import { TrendCard, type Trend } from './TrendCard';

interface Measure {
  question: string;
  value: (metrics: EfficiencyMetrics) => number | null;
  format: (value: number) => string;
  unit?: string;
  diffUnit?: string;
  better: 'up' | 'down';
}

const PERIOD_NOTES: Record<InsightPeriod, { question: string; earlier: string }> = {
  day: { question: 'Is today better than yesterday?', earlier: 'yesterday' },
  week: { question: 'Is this week better than the last?', earlier: 'in the 7 days before' },
  month: { question: 'Is this month better than the last?', earlier: 'in the 30 days before' },
};

const SAME_WITHIN = 0.02;

const perFinished = (metrics: EfficiencyMetrics, total: number) => (metrics.finished > 0 ? total / metrics.finished : null);

const whole = (value: number) => String(Math.round(value));

const MEASURES: readonly Measure[] = [
  {
    question: 'Done first try',
    value: (m) => (m.finished > 0 ? (100 * m.firstRound) / m.finished : null),
    format: whole,
    unit: '%',
    diffUnit: ' points',
    better: 'up',
  },
  {
    question: 'Rounds per run',
    value: (m) => (m.finished > 0 ? m.avgRounds : null),
    format: (v) => v.toFixed(1),
    unit: ' rounds',
    better: 'down',
  },
  {
    question: 'Tokens per finished run',
    value: (m) => perFinished(m, m.finishedTokens),
    format: formatTokens,
    better: 'down',
  },
  { question: 'Waiting for you', value: (m) => m.waitMinutes, format: whole, unit: ' minutes', better: 'down' },
];

function trend(now: number | null, before: number | null, measure: Measure): Trend {
  if (now === null || before === null) return 'same';
  const diff = now - before;
  if (Math.abs(diff) < Math.max(0.05, Math.abs(before) * SAME_WITHIN)) return 'same';
  return diff > 0 === (measure.better === 'up') ? 'better' : 'worse';
}

function verdict(now: number | null, before: number | null, measure: Measure, period: InsightPeriod): string {
  if (now === null) return `no finished runs ${PERIOD_WORDS[period].now}`;
  if (before === null) return 'no finished runs before that';
  const change = trend(now, before, measure);
  if (change === 'same') return 'about the same';
  return `${measure.format(Math.abs(now - before))}${measure.diffUnit ?? measure.unit ?? ''} ${change}`;
}

export function PeriodTrend({ runs, period, onPeriodChange }: PeriodProps & { runs: readonly Run[] }) {
  const { now, before } = periodTrend(runs, PERIOD_DAYS[period]);
  return (
    <Panel padding="md" className="space-y-3">
      <PeriodHeading title={PERIOD_NOTES[period].question} period={period} onPeriodChange={onPeriodChange} />
      <p className="text-style-caption">
        {count(now.finished, 'finished run')} {PERIOD_WORDS[period].now}, {count(before.finished, 'finished run')}{' '}
        {PERIOD_NOTES[period].earlier}
      </p>
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {MEASURES.map((measure) => {
          const values = [measure.value(now), measure.value(before)] as const;
          const change = trend(...values, measure);
          return (
            <TrendCard
              key={measure.question}
              question={measure.question}
              now={values[0]}
              before={values[1]}
              format={measure.format}
              unit={measure.unit}
              trend={change}
              verdict={verdict(...values, measure, period)}
            />
          );
        })}
      </dl>
    </Panel>
  );
}

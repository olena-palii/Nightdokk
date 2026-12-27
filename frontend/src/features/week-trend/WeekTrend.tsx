import { weekTrend, type EfficiencyMetrics } from '@/domain/efficiency';
import { formatTokens } from '@/domain/format';
import type { Run } from '@/domain/types';
import { count } from '@/domain/usageMetrics';
import { Panel, cx } from '@/ui';

interface Measure {
  question: string;
  value: (metrics: EfficiencyMetrics) => number | null;
  format: (value: number) => string;
  unit?: string;
  diffUnit?: string;
  better: 'up' | 'down';
}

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

type Trend = 'better' | 'worse' | 'same';

function trend(now: number | null, before: number | null, measure: Measure): Trend {
  if (now === null || before === null) return 'same';
  const diff = now - before;
  if (Math.abs(diff) < Math.max(0.05, Math.abs(before) * SAME_WITHIN)) return 'same';
  return diff > 0 === (measure.better === 'up') ? 'better' : 'worse';
}

function Values({ now, before, measure }: { now: number | null; before: number | null; measure: Measure }) {
  const { format, unit = '' } = measure;
  const sign = unit === '%' ? unit : '';
  return (
    <dd className="tabular-nums text-style-title text-heading">
      {before !== null && (
        <span className="text-text-muted">
          {format(before)}
          {sign} <span aria-hidden>→</span>
          <span className="sr-only">to</span>{' '}
        </span>
      )}
      {now === null ? '—' : `${format(now)}${sign}`}
      {now !== null && !sign && unit && <span className="text-style-caption">{unit}</span>}
    </dd>
  );
}

const TREND_CLASS: Record<Trend, string> = { better: 'font-bold text-success-text', worse: 'font-bold text-danger-text', same: '' };

function verdict(now: number | null, before: number | null, measure: Measure): string {
  if (now === null) return 'no finished runs this week';
  if (before === null) return 'no finished runs the week before';
  const change = trend(now, before, measure);
  if (change === 'same') return 'about the same';
  return `${measure.format(Math.abs(now - before))}${measure.diffUnit ?? measure.unit ?? ''} ${change}`;
}

export function WeekTrend({ runs }: { runs: readonly Run[] }) {
  const { now, before } = weekTrend(runs);
  return (
    <Panel padding="md" className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-style-heading">Is this week better than the last?</h2>
        <span className="text-style-caption">
          Last 7 days: {count(now.finished, 'finished run')} · the 7 before: {count(before.finished, 'finished run')}
        </span>
      </div>
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {MEASURES.map((measure) => {
          const values = [measure.value(now), measure.value(before)] as const;
          const change = trend(...values, measure);
          return (
            <Panel padding="sm" key={measure.question} data-trend={change} className="space-y-1 bg-surface-muted">
              <dt className="text-style-overline">{measure.question}</dt>
              <Values now={values[0]} before={values[1]} measure={measure} />
              <dd className={cx('text-style-caption', TREND_CLASS[change])}>{verdict(...values, measure)}</dd>
            </Panel>
          );
        })}
      </dl>
    </Panel>
  );
}

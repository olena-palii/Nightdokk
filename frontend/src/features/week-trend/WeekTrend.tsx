import { weekTrend, type EfficiencyMetrics } from '@/domain/efficiency';
import { formatTokens } from '@/domain/format';
import type { Run } from '@/domain/types';
import { count } from '@/domain/usageMetrics';
import { Panel, cx } from '@/ui';

interface Measure {
  question: string;
  value: (metrics: EfficiencyMetrics) => number | null;
  format: (value: number) => string;
  formatDiff?: (value: number) => string;
  better: 'up' | 'down';
}

const SAME_WITHIN = 0.02;

const perFinished = (metrics: EfficiencyMetrics, total: number) => (metrics.finished > 0 ? total / metrics.finished : null);

const MEASURES: readonly Measure[] = [
  {
    question: 'Done first try',
    value: (m) => (m.finished > 0 ? (100 * m.firstRound) / m.finished : null),
    format: (v) => `${String(Math.round(v))}%`,
    formatDiff: (v) => `${String(Math.round(v))} points`,
    better: 'up',
  },
  { question: 'Rounds per run', value: (m) => (m.finished > 0 ? m.avgRounds : null), format: (v) => v.toFixed(1), better: 'down' },
  {
    question: 'Tokens per finished run',
    value: (m) => perFinished(m, m.finishedTokens),
    format: formatTokens,
    better: 'down',
  },
  { question: 'Minutes waiting for you', value: (m) => m.waitMinutes, format: (v) => String(Math.round(v)), better: 'down' },
];

type Trend = 'better' | 'worse' | 'same';

function trend(now: number | null, before: number | null, measure: Measure): Trend {
  if (now === null || before === null) return 'same';
  const diff = now - before;
  if (Math.abs(diff) < Math.max(0.05, Math.abs(before) * SAME_WITHIN)) return 'same';
  return diff > 0 === (measure.better === 'up') ? 'better' : 'worse';
}

function Change({ now, before, measure }: { now: number; before: number | null; measure: Measure }) {
  if (before === null) return <span className="text-style-caption">no finished runs the week before</span>;
  const diff = now - before;
  const good = trend(now, before, measure) === 'better';
  if (trend(now, before, measure) === 'same')
    return <span className="text-style-caption">= about the same as the week before ({measure.format(before)})</span>;
  return (
    <span className={cx('text-style-caption font-bold', good ? 'text-success-text' : 'text-danger-text')}>
      {diff > 0 ? '▲' : '▼'} {(measure.formatDiff ?? measure.format)(Math.abs(diff))} {good ? 'better' : 'worse'} than the week before (
      {measure.format(before)})
    </span>
  );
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
          const value = measure.value(now);
          return (
            <div
              key={measure.question}
              data-trend={trend(value, measure.value(before), measure)}
              className="metric space-y-1 border rounded-panel border-border bg-surface-muted p-panel-sm">
              <dt className="text-style-overline">{measure.question}</dt>
              <dd className="tabular-nums text-style-title text-heading">{value === null ? '—' : measure.format(value)}</dd>
              <dd>
                {value === null ? (
                  <span className="text-style-caption">no finished runs this week</span>
                ) : (
                  <Change now={value} before={measure.value(before)} measure={measure} />
                )}
              </dd>
            </div>
          );
        })}
      </dl>
    </Panel>
  );
}

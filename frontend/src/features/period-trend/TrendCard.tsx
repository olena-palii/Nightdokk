import { Panel, cx } from '@/ui';

export type Trend = 'better' | 'worse' | 'same';

const TREND_CLASS: Record<Trend, string> = { better: 'font-bold text-success-text', worse: 'font-bold text-danger-text', same: '' };

export interface TrendCardProps {
  question: string;
  now: number | null;
  before: number | null;
  format: (value: number) => string;
  unit?: string;
  trend: Trend;
  verdict: string;
}

export function TrendCard({ question, now, before, format, unit = '', trend, verdict }: TrendCardProps) {
  const sign = unit === '%' ? unit : '';
  return (
    <Panel padding="sm" data-trend={trend} className="space-y-1 bg-surface-muted">
      <dt className="text-style-overline">{question}</dt>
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
      <dd className={cx('text-style-caption', TREND_CLASS[trend])}>{verdict}</dd>
    </Panel>
  );
}

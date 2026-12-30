import { endsByPeriod, type EndsBucket } from '@/domain/efficiency';
import type { InsightPeriod } from '@/domain/pullRequestInsights';
import { AxisLabels } from '@/features/axis-labels/AxisLabels';
import type { Run } from '@/domain/types';
import { PeriodHeading, type PeriodProps } from '@/features/period-switch/PeriodHeading';
import { Panel, cx } from '@/ui';

const PARTS = [
  { key: 'firstRound', label: 'First try', colour: 'chart-good' },
  { key: 'sentBack', label: 'Sent back, then done', colour: 'chart-warn' },
  { key: 'failed', label: 'Failed', colour: 'chart-bad' },
] as const;

const PERIOD_NOTES: Record<InsightPeriod, { bar: string; now: string }> = {
  day: { bar: 'day', now: 'today' },
  week: { bar: 'week', now: 'this week' },
  month: { bar: 'month', now: 'this month' },
};

const totalOf = (bucket: EndsBucket) => bucket.firstRound + bucket.sentBack + bucket.failed;

function share(bucket: EndsBucket | undefined) {
  return bucket && totalOf(bucket) > 0 ? Math.round((100 * bucket.firstRound) / totalOf(bucket)) : null;
}

export function RunPath({ runs, period, onPeriodChange }: PeriodProps & { runs: readonly Run[] }) {
  const { bar, now } = PERIOD_NOTES[period];
  const buckets = endsByPeriod(runs, period);
  const peak = Math.max(1, ...buckets.map(totalOf));
  const [earlier, later] = [share(buckets.at(-2)), share(buckets.at(-1))];
  const direction =
    earlier === null || later === null
      ? 'Too few finished runs to see a direction.'
      : later === earlier
        ? `First-try share held at ${String(later)}%.`
        : `First-try share went ${later > earlier ? 'up' : 'down'} from ${String(earlier)}% to ${String(later)}% ${now}.`;
  return (
    <Panel padding="md" className="space-y-3">
      <PeriodHeading title="Is more work getting through first try?" period={period} onPeriodChange={onPeriodChange} />
      <p className="text-style-caption">
        {direction} Finished runs per {bar}.
      </p>
      <ol
        className="grid h-48 items-end gap-1 chart-base"
        style={{ gridTemplateColumns: `repeat(${String(buckets.length)}, minmax(0, 1fr))` }}>
        {buckets.map((bucket) => {
          const total = totalOf(bucket);
          const words = PARTS.map(({ key, label }) => `${String(bucket[key])} ${label.toLowerCase()}`).join(', ');
          return (
            <li
              key={bucket.start}
              aria-label={`${bucket.label}: ${total === 0 ? 'no finished runs' : words}`}
              title={words}
              className="flex h-full flex-col justify-end text-style-caption font-bold">
              {total > 0 && <span className="column-figure text-center">{total}</span>}
              <div
                data-upright
                className="chart-stack flex flex-col-reverse overflow-hidden"
                style={{ height: `${String((85 * total) / peak)}%` }}>
                {PARTS.filter(({ key }) => bucket[key] > 0).map(({ key, colour }) => (
                  <div key={key} className={colour} style={{ flexGrow: bucket[key] }} />
                ))}
              </div>
            </li>
          );
        })}
      </ol>
      <AxisLabels className="gap-1" labels={buckets.map(({ start, end, label }) => ({ key: start, text: label, dateTime: end }))} />
      <ul className="flex flex-wrap gap-3 text-style-caption">
        {PARTS.map(({ key, label, colour }) => (
          <li key={key} className="flex items-center gap-1.5">
            <span className={cx('chart-swatch', colour)} />
            {label}
          </li>
        ))}
      </ul>
    </Panel>
  );
}

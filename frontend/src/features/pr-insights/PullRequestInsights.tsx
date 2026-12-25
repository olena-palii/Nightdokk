import { useState } from 'react';
import {
  formatMergeTime,
  hoursToMerge,
  insightBuckets,
  median,
  type InsightBucket,
  type InsightPeriod,
  type MergedPullRequest,
} from '@/domain/pullRequestInsights';
import { AxisLabels } from '@/features/axis-labels/AxisLabels';
import { useClearLabels } from '@/features/axis-labels/useClearLabels';
import { Chip, EmptyState, Panel, cx } from '@/ui';

interface PeriodNames {
  label: string;
  noun: string;
  current: string;
  previous: string;
}
const PERIODS: Record<InsightPeriod, PeriodNames> = {
  day: { label: 'Day', noun: 'day', current: 'Today', previous: 'yesterday' },
  week: { label: 'Week', noun: 'week', current: 'This week', previous: 'previous week' },
  month: { label: 'Month', noun: 'month', current: 'This month so far', previous: 'previous month' },
};
const PERIOD_ORDER = ['day', 'week', 'month'] as const;

const NOTE: Record<InsightPeriod, string> = {
  day: 'By the day each pull request merged.',
  week: 'Weeks run 7 days; dates mark the last day of each week.',
  month: 'Calendar months; the current month is counted so far.',
};

const percent = (ratio: number) => `${String(Math.round(ratio * 1000) / 10)}%`;

function rangeLabel({ start, end }: InsightBucket) {
  return start === end ? start : `${start} – ${end}`;
}

function ChartRow({
  title,
  summary,
  buckets,
  value,
  format,
  barClass,
}: {
  title: string;
  summary: string;
  buckets: readonly InsightBucket[];
  value: (bucket: InsightBucket) => number | null;
  format: (value: number) => string;
  barClass: string;
}) {
  const peak = Math.max(0, ...buckets.map((bucket) => value(bucket) ?? 0)) || 1;
  const amounts = buckets.map(value);
  const texts = amounts.map((amount) => (amount === null ? '' : format(amount)));
  const { container, shown } = useClearLabels<HTMLOListElement>(texts.join('|'));
  const labelled = amounts.flatMap((amount, index) => (amount === null ? [] : [index]));
  return (
    <section aria-label={title} className="min-w-0">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h3 className="text-style-heading">{title}</h3>
        <span className="text-style-caption tabular-nums">{summary}</span>
      </div>
      <ol
        ref={container}
        className="mt-3 grid gap-1 tabular-nums @md:gap-2"
        style={{ gridTemplateColumns: `repeat(${String(buckets.length)}, minmax(0, 1fr))` }}>
        {buckets.map((bucket, index) => {
          const amount = amounts[index] ?? null;
          const description = `${rangeLabel(bucket)} · ${amount === null ? 'No merges' : format(amount)}`;
          const crowded = shown?.has(labelled.indexOf(index)) === false;
          return (
            <li key={bucket.start} title={description} aria-label={description} className="min-w-0 text-center">
              <div className="chart-base chart-grid flex h-44 flex-col items-center justify-end text-style-label">
                {amount !== null && (
                  <span data-chart-value="" className={cx('column-figure mb-1 truncate', crowded && 'invisible')}>
                    {format(amount)}
                  </span>
                )}
                <div
                  className={cx('w-(--token-chart-column) max-w-12', barClass)}
                  style={{ height: percent((0.75 * (amount ?? 0)) / peak) }}
                />
              </div>
            </li>
          );
        })}
      </ol>
      <AxisLabels
        className="mt-1.5 gap-1 @md:gap-2"
        labels={buckets.map((bucket) => ({ key: bucket.start, text: bucket.label, dateTime: bucket.end }))}
      />
    </section>
  );
}

function throughputSummary(current: InsightBucket | undefined, previous: InsightBucket | undefined, names: PeriodNames) {
  if (!current || !previous) return '';
  const difference = current.merged - previous.merged;
  const change = difference === 0 ? 'same as' : `${difference > 0 ? '+' : '−'}${String(Math.abs(difference))} vs`;
  return `${names.current} ${String(current.merged)} · ${change} ${names.previous}`;
}

function mergeTimeSummary(current: InsightBucket | undefined, previous: InsightBucket | undefined, names: PeriodNames) {
  const before = previous?.medianHours == null ? '' : ` · ${names.previous} ${formatMergeTime(previous.medianHours)}`;
  const now = current?.medianHours == null ? 'no merges' : formatMergeTime(current.medianHours);
  return `${names.current} ${now}${before}`;
}

export function PullRequestInsights({ pullRequests }: { pullRequests: readonly MergedPullRequest[] }) {
  const [period, setPeriod] = useState<InsightPeriod>('week');
  const buckets = insightBuckets(pullRequests, period);
  const names = PERIODS[period];
  const inRange = pullRequests.filter((pr) => {
    const day = pr.mergedAt.slice(0, 10);
    return buckets[0] !== undefined && day >= buckets[0].start;
  });
  const overallMedian = median(inRange.map(hoursToMerge));
  const [previous, current] = buckets.slice(-2);

  if (pullRequests.length === 0) {
    return <EmptyState>No merged pull requests yet. They appear here once an agent's work is merged.</EmptyState>;
  }

  return (
    <Panel padding="md" className="@container space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-style-body tabular-nums">
          {String(inRange.length)} merged
          {overallMedian !== null && <> · median time to merge {formatMergeTime(overallMedian)}</>}
          <span className="text-style-caption">
            {' '}
            · last {String(buckets.length)} {names.noun}s
          </span>
        </p>
        <div className="flex gap-2" role="group" aria-label="Group by">
          {PERIOD_ORDER.map((id) => (
            <Chip key={id} selected={period === id} onClick={() => setPeriod(id)}>
              {PERIODS[id].label}
            </Chip>
          ))}
        </div>
      </div>
      <ChartRow
        title="Pull request throughput"
        summary={throughputSummary(current, previous, names)}
        buckets={buckets}
        value={(bucket) => bucket.merged}
        format={String}
        barClass="chart-good"
      />
      <ChartRow
        title="Median time to merge"
        summary={mergeTimeSummary(current, previous, names)}
        buckets={buckets}
        value={(bucket) => bucket.medianHours}
        format={formatMergeTime}
        barClass="chart-review"
      />
      <p className="text-style-caption">{NOTE[period]} Time to merge runs from opening a pull request to merging it.</p>
    </Panel>
  );
}

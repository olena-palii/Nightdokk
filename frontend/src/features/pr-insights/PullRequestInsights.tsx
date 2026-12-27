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

const PERIOD_LABELS: Record<InsightPeriod, string> = { day: 'Day', week: 'Week', month: 'Month' };
const PERIOD_ORDER = ['day', 'week', 'month'] as const;

const PLOT_SHARE = 0.75;

const percent = (ratio: number) => `${String(Math.round(ratio * 1000) / 10)}%`;

function rangeLabel({ start, end }: InsightBucket) {
  return start === end ? start : `${start} – ${end}`;
}

function ChartRow({
  title,
  buckets,
  middle,
  value,
  format,
  barClass,
}: {
  title: string;
  buckets: readonly InsightBucket[];
  middle: number | null;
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
    <Panel as="section" padding="sm" aria-label={title} className="min-w-0">
      <h3 className="text-style-subheading">{title}</h3>
      <div className="relative mt-3">
        {middle !== null && (
          <div aria-hidden className="absolute inset-x-0 top-0 h-44">
            <div
              data-median=""
              className="absolute inset-x-0 border-t border-dashed border-heading"
              style={{ bottom: percent((PLOT_SHARE * middle) / peak) }}
            />
          </div>
        )}
        <ol
          ref={container}
          className="grid gap-1 tabular-nums @md:gap-2"
          style={{ gridTemplateColumns: `repeat(${String(buckets.length)}, minmax(0, 1fr))` }}>
          {buckets.map((bucket, index) => {
            const amount = amounts[index] ?? null;
            const description = `${rangeLabel(bucket)} · ${amount === null ? 'No merges' : format(amount)}`;
            const crowded = shown?.has(labelled.indexOf(index)) === false;
            return (
              <li key={bucket.start} title={description} aria-label={description} className="min-w-0 text-center">
                <div className="chart-base chart-grid flex h-44 flex-col items-center justify-end text-style-label">
                  {amount !== null && (
                    <span
                      data-chart-value=""
                      className={cx('column-figure relative mb-1 truncate bg-surface-elevated', crowded && 'invisible')}>
                      {format(amount)}
                    </span>
                  )}
                  <div
                    className={cx('w-(--token-chart-column) max-w-12', barClass)}
                    style={{ height: percent((PLOT_SHARE * (amount ?? 0)) / peak) }}
                  />
                </div>
              </li>
            );
          })}
        </ol>
      </div>
      <AxisLabels
        className="mt-1.5 gap-1 @md:gap-2"
        labels={buckets.map((bucket) => ({ key: bucket.start, text: bucket.label, dateTime: bucket.end }))}
      />
      {middle !== null && (
        <p className="mt-2 flex items-center gap-1.5 text-style-caption tabular-nums">
          <span aria-hidden className="w-4 border-t border-dashed border-heading" />
          Median {format(middle)}
        </p>
      )}
    </Panel>
  );
}

export function PullRequestInsights({ pullRequests }: { pullRequests: readonly MergedPullRequest[] }) {
  const [period, setPeriod] = useState<InsightPeriod>('week');
  const buckets = insightBuckets(pullRequests, period);
  const inRange = pullRequests.filter((pr) => {
    const day = pr.mergedAt.slice(0, 10);
    return buckets[0] !== undefined && day >= buckets[0].start;
  });

  if (pullRequests.length === 0) {
    return <EmptyState>No merged pull requests yet. They appear here once an agent's work is merged.</EmptyState>;
  }

  return (
    <Panel padding="md" className="@container space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-style-heading">How fast do pull requests get merged?</h2>
        <div className="flex gap-2" role="group" aria-label="Group by">
          {PERIOD_ORDER.map((id) => (
            <Chip key={id} selected={period === id} onClick={() => setPeriod(id)}>
              {PERIOD_LABELS[id]}
            </Chip>
          ))}
        </div>
      </div>
      <p className="text-style-caption">Time to merge runs from opening a pull request to merging it.</p>
      <div className="grid grid-cols-1 gap-3 @4xl:grid-cols-2">
        <ChartRow
          title="Pull request throughput"
          buckets={buckets}
          middle={median(buckets.map((bucket) => bucket.merged))}
          value={(bucket) => bucket.merged}
          format={String}
          barClass="chart-good"
        />
        <ChartRow
          title="Median time to merge"
          buckets={buckets}
          middle={median(inRange.map(hoursToMerge))}
          value={(bucket) => bucket.medianHours}
          format={formatMergeTime}
          barClass="chart-review"
        />
      </div>
    </Panel>
  );
}

import { useState } from 'react';
import { TODAY } from '@/domain/today';
import { Chip, Panel } from '@/ui';
import { issueBuckets } from '@/features/week-bars/WeekBars';
import type { Usage } from '@/domain/usage';
import { count } from '@/domain/usageMetrics';

const shortDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const percent = (ratio: number) => `${String(ratio * 100)}%`;

export function IssueTrend({ runs }: { runs: Usage[] }) {
  const [scale, setScale] = useState<'weeks' | 'days'>('weeks');
  const buckets = issueBuckets(
    runs.flatMap((run) => run.issues),
    scale,
  ).reverse();
  const peak = Math.max(1, ...buckets.map(({ agent, review }) => agent + review));
  const agents = buckets.reduce((sum, item) => sum + item.agent, 0);
  const manual = buckets.reduce((sum, item) => sum + item.review, 0);

  return (
    <Panel padding="md" className="@container">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-style-heading">Issue trend</h3>
        <div className="flex gap-2" role="group" aria-label="Trend period">
          {(['days', 'weeks'] as const).map((unit) => (
            <Chip key={unit} selected={scale === unit} onClick={() => setScale(unit)}>
              {buckets.length} {unit}
            </Chip>
          ))}
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1 text-style-caption tabular-nums">
        <span>
          {count(runs.length, 'run')} · {count(agents + manual, 'linked issue')}
        </span>
        <span className="inline-flex items-center gap-2">
          <span className="chart-swatch chart-review" />
          Agent · {agents}
        </span>
        <span className="inline-flex items-center gap-2">
          <span className="chart-swatch chart-manual signal-strip" />
          Manual review · {manual}
        </span>
      </div>
      <ol
        aria-label={`Issues by ${scale === 'weeks' ? 'week ending' : 'day'}`}
        className="mt-4 grid grid-cols-8 gap-1 tabular-nums @md:gap-3">
        {buckets.map(({ agent, review }, index) => {
          const end = new Date(TODAY);
          end.setUTCDate(end.getUTCDate() - (buckets.length - index - 1) * (scale === 'weeks' ? 7 : 1));
          const date = shortDate.format(end);
          const total = agent + review;
          const summary = `${date} · ${String(agent)} agent · ${String(review)} manual`;
          return (
            <li key={date} title={summary} aria-label={summary} className="min-w-0 text-center">
              <div className="chart-plot flex h-48 flex-col items-center justify-end text-style-label text-heading font-semibold">
                <span className="column-figure mb-1 tabular-nums">{total}</span>
                <div
                  className="flex w-(--token-chart-column) max-w-14 flex-col-reverse rounded-stack overflow-hidden"
                  style={{ height: percent((0.78 * total) / peak) }}>
                  {total > 0 && (
                    <>
                      <span className="chart-review" style={{ height: percent(agent / total) }} />
                      <span className="chart-manual signal-strip" style={{ height: percent(review / total) }} />
                    </>
                  )}
                </div>
              </div>
              <time className="mt-1.5 block text-style-caption" dateTime={end.toISOString().slice(0, 10)}>
                {date}
              </time>
            </li>
          );
        })}
      </ol>
      <p className="mt-2 text-style-caption">
        {agents + manual === 0
          ? 'No linked issues in this period.'
          : scale === 'weeks'
            ? 'Dates mark the end of each week.'
            : 'By date logged.'}
      </p>
    </Panel>
  );
}

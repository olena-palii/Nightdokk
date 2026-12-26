import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { CostBar } from '@/domain/reviewCost';
import type { ProjectArea } from '@/domain/skillExpectation';
import { LineCounts } from '@/features/pull-request-link/LineChanges';
import { Badge, Button, ChartMark, type ChartMarkProps, cx, focusRing, type StatusTone } from '@/ui';
import { formatAmount, PART_LOOK, ReviewerIcon } from '@/features/review-cost-parts/reviewers';
import { useHistoryScroll } from './useHistoryScroll';

const percent = (share: number) => `${String(100 * share)}%`;

export type BarFacts = (bar: CostBar) => ChartMarkProps['facts'];

const AREA_TONES: Record<ProjectArea, StatusTone> = { docs: 'done', backend: 'attention', ui: 'run', data: 'review', infra: 'quiet' };

function areasOf({ areas }: CostBar) {
  if (areas.length === 0) return undefined;
  const labels = areas.map((area) => `area/${area}`);
  return {
    text: `Areas ${labels.join(' ')}`,
    content: (
      <div className="flex items-start justify-between gap-4">
        Areas
        <span className="flex flex-wrap justify-end gap-1">
          {areas.map((area) => (
            <Badge key={area} tone={AREA_TONES[area]}>
              area/{area}
            </Badge>
          ))}
        </span>
      </div>
    ),
  };
}

function sizeOf({ added, removed, files }: CostBar) {
  const changed = `${String(files)} ${files === 1 ? 'file' : 'files'}`;
  return {
    text: `Pull request size ${String(added)} lines added, ${String(removed)} removed in ${changed}`,
    content: (
      <p className="flex items-baseline justify-between gap-4 whitespace-nowrap">
        Pull request size
        <span>
          <LineCounts added={added} removed={removed} /> · {changed}
        </span>
      </p>
    ),
  };
}

function Column({ bar, top, factsOf }: { bar: CostBar; top: number; factsOf: BarFacts }) {
  const height = percent(Math.min(1, bar.value / top));
  return (
    <ChartMark
      title={`Pull request #${String(bar.pullRequest)}`}
      facts={factsOf(bar)}
      header={areasOf(bar)}
      footer={sizeOf(bar)}
      className="group block w-full hover:bg-hover">
      <span className="relative mt-6 block h-48">
        <span className="absolute inset-x-0 text-center text-style-caption text-text tabular-nums" style={{ bottom: height }}>
          {formatAmount(bar.value)}
        </span>
        <span
          className="chart-stack absolute bottom-0 left-1/2 flex min-h-0.5 w-(--token-chart-column) max-w-9 -translate-x-1/2 flex-col-reverse overflow-hidden"
          style={{ height }}>
          {bar.parts.map(({ part, value }) => (
            <span key={part} className={`w-full ${PART_LOOK[part].className}`} style={{ height: percent(value / bar.value) }} />
          ))}
          {bar.value > top && <span data-cut="" className="chart-cut absolute inset-x-0 top-4" />}
        </span>
      </span>
      <span className="chart-tick block pt-2 text-center tabular-nums">#{bar.pullRequest}</span>
      <span className="flex justify-center gap-1 pt-1 pb-2">
        {bar.reviewers.map((reviewer) => (
          <ReviewerIcon key={reviewer} reviewer={reviewer} />
        ))}
      </span>
    </ChartMark>
  );
}

export function HistoryPlot({
  title,
  bars,
  ticks,
  unit,
  factsOf,
}: {
  title: string;
  bars: readonly CostBar[];
  ticks: readonly number[];
  unit: string;
  factsOf: BarFacts;
}) {
  const top = ticks.at(-1) ?? 1;
  const { setRegion, readPlace, turn, shown, start, scrolls } = useHistoryScroll(bars.length);
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2">
        <div aria-hidden className="relative mt-6 h-48 w-10">
          {ticks.map((tick) => (
            <span key={tick} className="chart-tick absolute right-0 translate-y-1/2 tabular-nums" style={{ bottom: percent(tick / top) }}>
              {formatAmount(tick)}
            </span>
          ))}
        </div>
        <div className="min-w-0">
          <div
            ref={setRegion}
            role="region"
            aria-label={`${title}, scrollable`}
            tabIndex={0}
            onScroll={readPlace}
            className={cx('relative snap-x snap-mandatory overflow-x-auto', focusRing)}>
            <div className="relative" style={{ width: percent(bars.length / shown) }}>
              <div aria-hidden className="absolute inset-x-0 top-6 h-48">
                {ticks.map((tick) => (
                  <span
                    key={tick}
                    className={cx('absolute inset-x-0 border-t', tick === 0 ? 'border-border-strong' : 'border-divider')}
                    style={{ bottom: percent(tick / top) }}
                  />
                ))}
              </div>
              <ol aria-label={`${title} in ${unit}, oldest first`} className="relative flex">
                {bars.map((bar) => (
                  <li key={bar.key} className="max-w-24 shrink-0 snap-start" style={{ width: percent(1 / bars.length) }}>
                    <Column bar={bar} top={top} factsOf={factsOf} />
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </div>
      </div>
      {scrolls && (
        <div className="flex items-center justify-between gap-2">
          <Button size="sm" variant="secondary" disabled={start === 0} onClick={() => turn(-1)}>
            <ChevronLeft size={14} aria-hidden /> Older
          </Button>
          <span className="text-style-caption tabular-nums">
            {start + 1}–{start + shown} of {bars.length}
          </span>
          <Button size="sm" variant="secondary" disabled={start + shown >= bars.length} onClick={() => turn(1)}>
            Newer <ChevronRight size={14} aria-hidden />
          </Button>
        </div>
      )}
    </div>
  );
}

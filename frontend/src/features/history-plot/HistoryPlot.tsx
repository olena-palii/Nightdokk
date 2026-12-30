import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button, ChartMark, type ChartMarkProps, cx, focusRing } from '@/ui';
import { useHistoryScroll } from './useHistoryScroll';

const percent = (share: number) => `${String(100 * share)}%`;

export interface HistoryBar {
  key: string;
  pullRequest: number;
  value: number;
}

export interface HistoryLook<B extends HistoryBar> {
  format: (value: number) => string;
  factsOf: (bar: B) => ChartMarkProps['facts'];
  headerOf: (bar: B) => ChartMarkProps['header'];
  fillOf: (bar: B) => ReactNode;
  footOf?: (bar: B) => ReactNode;
}

function Column<B extends HistoryBar>({ bar, top, look, guided }: { bar: B; top: number; look: HistoryLook<B>; guided: boolean }) {
  const height = percent(Math.min(1, bar.value / top));
  return (
    <ChartMark
      title={`PR #${String(bar.pullRequest)}`}
      facts={look.factsOf(bar)}
      header={look.headerOf(bar)}
      className={cx('group block w-full hover:bg-hover', !look.footOf && 'pb-2')}>
      <span className="relative mt-6 block h-48">
        <span className="absolute inset-x-0 text-center text-style-caption column-figure tabular-nums" style={{ bottom: height }}>
          {guided ? <span className="bg-surface-elevated px-0.5">{look.format(bar.value)}</span> : look.format(bar.value)}
        </span>
        <span
          data-upright
          className="chart-stack absolute bottom-0 left-1/2 flex min-h-0.5 w-(--token-chart-column) max-w-9 -translate-x-1/2 flex-col-reverse overflow-hidden"
          style={{ height }}>
          {look.fillOf(bar)}
          {bar.value > top && <span data-cut="" className="chart-cut absolute inset-x-0 top-4" />}
        </span>
      </span>
      <span className="chart-tick block pt-2 text-center tabular-nums">#{bar.pullRequest}</span>
      {look.footOf?.(bar)}
    </ChartMark>
  );
}

export function HistoryPlot<B extends HistoryBar>({
  title,
  bars,
  ticks,
  unit,
  look,
  guide,
}: {
  title: string;
  bars: readonly B[];
  ticks: readonly number[];
  unit: string;
  look: HistoryLook<B>;
  guide?: number;
}) {
  const top = ticks.at(-1) ?? 1;
  const { setRegion, readPlace, turn, shown, start, scrolls } = useHistoryScroll(bars.length);
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2">
        <div aria-hidden className="relative mt-6 h-48 w-10">
          {ticks.map((tick) => (
            <span key={tick} className="chart-tick absolute right-0 translate-y-1/2 tabular-nums" style={{ bottom: percent(tick / top) }}>
              {look.format(tick)}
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
                {guide !== undefined && guide <= top && (
                  <span className="absolute inset-x-0 border-t border-dashed border-heading" style={{ bottom: percent(guide / top) }} />
                )}
              </div>
              <ol aria-label={`${title} in ${unit}, oldest first`} className="relative flex">
                {bars.map((bar) => (
                  <li key={bar.key} className="max-w-24 shrink-0 snap-start" style={{ width: percent(1 / bars.length) }}>
                    <Column bar={bar} top={top} look={look} guided={guide !== undefined} />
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

import { formatMoment } from '@/domain/format';
import { axisTicks, latestBars, REVIEWERS, reviewTokens, type CostBar } from '@/domain/reviewCost';
import { PartLegend } from '@/features/review-cost-parts/ReviewerCosts';
import { formatAmount, PART_LOOK } from '@/features/review-cost-parts/reviewers';
import { Panel } from '@/ui';
import { CostPlot, type BarFacts } from './CostPlot';
import { LatestNote } from './LatestNote';

const countFacts =
  (counted: ModelCountsProps['counted']): BarFacts =>
  (bar) => [
    [
      ...bar.parts.map(({ part, value }) => [PART_LOOK[part].label, String(value)] as const),
      ['Together', `${String(bar.value)} ${counted}${bar.value === 1 ? '' : 's'}`],
    ],
    [
      ...(counted === 'comment' ? [['Reviews', String(bar.reviews)] as const] : []),
      ['Tokens', formatAmount(reviewTokens(bar.used))],
      [`Tokens per ${counted}`, bar.value > 0 ? formatAmount(reviewTokens(bar.used) / bar.value) : '–'],
      ['Last finished', formatMoment(new Date(bar.finishedAt))],
    ],
  ];

export interface ModelCountsProps {
  title: string;
  note: string;
  counted: 'review' | 'comment';
  bars: readonly CostBar[];
}

export function ModelCounts({ title, note, counted, bars }: ModelCountsProps) {
  const latest = latestBars(bars);
  const ticks = axisTicks(Math.max(1, ...latest.map((bar) => bar.value)), { whole: true });
  return (
    <Panel as="section" aria-label={title} padding="md" className="min-w-0 space-y-3">
      <h2 className="text-style-heading">{title}</h2>
      <p className="text-style-caption">
        {note}
        <LatestNote />
      </p>
      <CostPlot title={title} bars={latest} ticks={ticks} unit={`${counted}s`} factsOf={countFacts(counted)} />
      <PartLegend label="Models" parts={REVIEWERS} />
    </Panel>
  );
}

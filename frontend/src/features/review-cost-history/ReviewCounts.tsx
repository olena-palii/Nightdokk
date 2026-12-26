import { formatMoment } from '@/domain/format';
import { axisTicks, latestBars, REVIEWERS, reviewCountBars, type PullRequestReview } from '@/domain/reviewCost';
import { PartLegend } from '@/features/review-cost-parts/ReviewerCosts';
import { PART_LOOK } from '@/features/review-cost-parts/reviewers';
import { Panel } from '@/ui';
import { HistoryPlot, type BarFacts } from './HistoryPlot';
import { LatestNote } from './LatestNote';

const TITLE = 'Number of reviews';

const countFacts: BarFacts = (bar) => [
  [
    ...bar.parts.map(({ part, value }) => [PART_LOOK[part].label, String(value)] as const),
    ['Together', `${String(bar.value)} ${bar.value === 1 ? 'review' : 'reviews'}`],
    ['Last finished', formatMoment(new Date(bar.finishedAt))],
  ],
];

export function ReviewCounts({ reviews }: { reviews: readonly PullRequestReview[] }) {
  const all = reviewCountBars(reviews);
  const bars = latestBars(all);
  const ticks = axisTicks(Math.max(...bars.map((bar) => bar.value)), { whole: true });
  return (
    <Panel as="section" aria-label={TITLE} padding="md" className="min-w-0 space-y-3 xl:col-span-2">
      <h2 className="text-style-heading">{TITLE}</h2>
      <p className="text-style-caption">
        How many times each model reviewed a pull request.
        <LatestNote shown={bars.length} total={all.length} />
      </p>
      <HistoryPlot title={TITLE} bars={bars} ticks={ticks} unit="reviews" factsOf={countFacts} />
      <PartLegend label="Models" parts={REVIEWERS} />
    </Panel>
  );
}

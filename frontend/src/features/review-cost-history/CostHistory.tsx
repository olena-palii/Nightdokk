import { formatMoment } from '@/domain/format';
import {
  axisTicks,
  costBars,
  latestBars,
  usualPeak,
  type PullRequestReview,
  type ReviewMeasure,
  type ReviewScope,
} from '@/domain/reviewCost';
import { EmptyState } from '@/ui';
import { CostPanel } from '@/features/review-cost-parts/CostPanel';
import { formatAmount, PART_LOOK, reviewerName } from '@/features/review-cost-parts/reviewers';
import { HistoryPlot, type BarFacts } from './HistoryPlot';
import { LatestNote } from './LatestNote';
import { TokenLegend } from '@/features/review-cost-parts/ReviewerCosts';

const costFacts =
  (unit: string): BarFacts =>
  (bar) => [
    ['Model', bar.reviewers.map(reviewerName).join(', ')],
    ...(bar.parts.length > 1 ? bar.parts.map(({ part, value }) => [PART_LOOK[part].label, formatAmount(value)] as const) : []),
    ['Together', `${formatAmount(bar.value)} ${unit}`],
    ...(bar.reviews > 1 ? [['Reviews', String(bar.reviews)] as const] : []),
    ['Finished', formatMoment(new Date(bar.finishedAt))],
  ];

export interface CostHistoryProps {
  title: string;
  note: string;
  reviews: readonly PullRequestReview[];
  scope: ReviewScope;
  scaleWith?: ReviewScope;
  measure?: ReviewMeasure;
}

export function CostHistory({ title, note, reviews, scope, scaleWith = scope, measure = 'tokens' }: CostHistoryProps) {
  return (
    <CostPanel title={title}>
      {(perLine) => {
        const all = costBars(reviews, { scope, measure, perLine });
        const bars = latestBars(all);
        const scaled = [...bars, ...(scaleWith === scope ? [] : latestBars(costBars(reviews, { scope: scaleWith, measure, perLine })))];
        const ticks = axisTicks(usualPeak(scaled.map((bar) => bar.value)));
        const unit = `${measure}${perLine ? ' per changed line' : ''}`;
        const cut = bars.some((bar) => bar.value > (ticks.at(-1) ?? 0));
        return (
          <>
            <p className="text-style-caption">
              {note}
              <LatestNote shown={bars.length} total={all.length} />
              {cut && ' A bar with a gap is cut to fit; its number is the full one.'}
            </p>
            {bars.length === 0 ? (
              <EmptyState>No reviews yet.</EmptyState>
            ) : (
              <HistoryPlot title={title} bars={bars} ticks={ticks} unit={unit} factsOf={costFacts(unit)} />
            )}
            {measure === 'tokens' && <TokenLegend />}
          </>
        );
      }}
    </CostPanel>
  );
}

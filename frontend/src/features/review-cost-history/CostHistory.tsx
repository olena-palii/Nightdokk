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
import { effortFacts, reviewerName, tokenFacts } from '@/features/review-cost-parts/reviewers';
import { HistoryPlot, type BarFacts } from './HistoryPlot';
import { LatestNote } from './LatestNote';
import { TokenLegend } from '@/features/review-cost-parts/ReviewerCosts';

const costFacts =
  (perLine: boolean): BarFacts =>
  (bar) => {
    const unit = perLine ? ' per line' : '';
    return [
      [
        ['Model', bar.reviewers.map(reviewerName).join(', ')],
        ...(bar.reviews > 1 ? [['Reviews', String(bar.reviews)] as const] : []),
        ...effortFacts(bar.used, unit),
        ['Finished', formatMoment(new Date(bar.finishedAt))],
      ],
      tokenFacts(bar.used, unit),
    ];
  };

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
              <HistoryPlot title={title} bars={bars} ticks={ticks} unit={unit} factsOf={costFacts(perLine)} />
            )}
            {measure === 'tokens' && <TokenLegend />}
          </>
        );
      }}
    </CostPanel>
  );
}

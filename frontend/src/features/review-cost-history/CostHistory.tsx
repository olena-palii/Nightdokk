import { axisTicks, costBars, usualPeak, type PullRequestReview, type ReviewMeasure, type ReviewScope } from '@/domain/reviewCost';
import { EmptyState } from '@/ui';
import { CostPanel } from '@/features/review-cost-parts/CostPanel';
import { HistoryPlot } from './HistoryPlot';
import { TokenLegend } from '@/features/review-cost-parts/ReviewerCosts';

export interface CostHistoryProps {
  title: string;
  note: string;
  reviews: readonly PullRequestReview[];
  scope: ReviewScope;
  scaleScope?: ReviewScope;
  measure?: ReviewMeasure;
}

export function CostHistory({ title, note, reviews, scope, scaleScope = scope, measure = 'tokens' }: CostHistoryProps) {
  return (
    <CostPanel title={title}>
      {(perLine) => {
        const bars = costBars(reviews, { scope, measure, perLine });
        const scaled = costBars(reviews, { scope: scaleScope, measure, perLine });
        const ticks = axisTicks(usualPeak(scaled.map((bar) => bar.value)));
        const cut = bars.some((bar) => bar.value > (ticks.at(-1) ?? 0));
        return (
          <>
            <p className="text-style-caption">
              {note}
              {cut && ' A bar with a gap is cut to fit; its number is the full one.'}
            </p>
            {bars.length === 0 ? (
              <EmptyState>No reviews yet.</EmptyState>
            ) : (
              <HistoryPlot title={title} bars={bars} ticks={ticks} unit={`${measure}${perLine ? ' per changed line' : ''}`} />
            )}
            {measure === 'tokens' && <TokenLegend />}
          </>
        );
      }}
    </CostPanel>
  );
}

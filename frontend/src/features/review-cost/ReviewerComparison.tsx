import { RECENT_DAYS, reviewerCosts, type PullRequestReview } from '@/domain/reviewCost';
import { CostPanel } from '@/features/review-cost-parts/CostPanel';
import { ReviewerCosts, TokenLegend } from '@/features/review-cost-parts/ReviewerCosts';

export function ReviewerComparison({ reviews }: { reviews: readonly PullRequestReview[] }) {
  return (
    <CostPanel title="Which model reviews cheaper?" otherCount="Per review">
      {(perLine) => {
        const costs = reviewerCosts(reviews, { perLine });
        return (
          <>
            <p className="text-style-caption">
              {costs.length > 0 ? 'Tokens of each model' : 'No reviews'} in the last {RECENT_DAYS} days.
            </p>
            {costs.length > 0 && (
              <>
                <ReviewerCosts label="Cost by model" costs={costs} peak={Math.max(...costs.map((cost) => cost.tokens))} perLine={perLine} />
                <TokenLegend />
              </>
            )}
          </>
        );
      }}
    </CostPanel>
  );
}

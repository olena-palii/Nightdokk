import { RECENT_DAYS, reviewerCosts, type PullRequestReview, type ReviewerCost } from '@/domain/reviewCost';
import { FEW_REVIEWS } from '@/domain/reviewFindings';
import { InfoHint } from '@/ui';
import { CostPanel } from '@/features/review-cost-parts/CostPanel';
import { ReviewerCosts, TokenLegend } from '@/features/review-cost-parts/ReviewerCosts';
import { reviewerName } from '@/features/review-cost-parts/reviewers';

function headline(costs: readonly ReviewerCost[], perLine: boolean): string {
  const [least, most] = [...costs].sort((a, b) => a.tokens - b.tokens);
  if (!least) return `No reviews in the last ${String(RECENT_DAYS)} days.`;
  const name = reviewerName(least.reviewer);
  if (!most) return `Only ${name} reviewed pull requests in the last ${String(RECENT_DAYS)} days.`;
  const few = costs.filter((cost) => cost.reviews < FEW_REVIEWS).map((cost) => reviewerName(cost.reviewer));
  const caution = few.length > 0 ? ` Too few reviews by ${few.join(' and ')} to be sure.` : '';
  return `In the last ${String(RECENT_DAYS)} days, ${reviewerName(most.reviewer)} used ${(most.tokens / least.tokens).toFixed(1)} times as many tokens per ${perLine ? 'changed line' : 'review'} as ${name}.${caution}`;
}

const COUNTING = (
  <InfoHint label="How the review cost is counted">
    <p>Per changed line: all tokens of a model divided by all lines added and removed in the changes it reviewed.</p>
    <p>Per review: the average of one review.</p>
    <p>Only reviews of the last {RECENT_DAYS} days count, because the models and the agents keep changing.</p>
    <p>Cache reads usually cost much less than input, so more tokens do not always mean a higher price.</p>
    <p>This compares cost only, not how many problems a model finds.</p>
  </InfoHint>
);

export function ReviewerComparison({ reviews }: { reviews: readonly PullRequestReview[] }) {
  return (
    <CostPanel title="Which model reviews cheaper?" hint={COUNTING} otherCount="Per review">
      {(perLine) => {
        const costs = reviewerCosts(reviews, { perLine });
        return (
          <>
            <p className="text-style-caption">{headline(costs, perLine)}</p>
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

import { reviewerCosts, type PullRequestReview, type ReviewerCost } from '@/domain/reviewCost';
import { InfoHint } from '@/ui';
import { CostPanel } from '@/features/review-cost-parts/CostPanel';
import { ReviewerCosts, TokenLegend } from '@/features/review-cost-parts/ReviewerCosts';
import { reviewerName } from '@/features/review-cost-parts/reviewers';

const FEW_REVIEWS = 5;

function headline(costs: readonly ReviewerCost[], perLine: boolean): string {
  const [least, most] = [...costs].sort((a, b) => a.tokens - b.tokens);
  if (!least) return '';
  const name = reviewerName(least.reviewer);
  if (!most) return `Only ${name} has reviewed pull requests so far.`;
  const few = costs.filter((cost) => cost.reviews < FEW_REVIEWS).map((cost) => reviewerName(cost.reviewer));
  const caution = few.length > 0 ? ` Too few reviews by ${few.join(' and ')} to be sure.` : '';
  return `${reviewerName(most.reviewer)} uses ${(most.tokens / least.tokens).toFixed(1)} times as many tokens per ${perLine ? 'changed line' : 'review'} as ${name}.${caution}`;
}

const COUNTING = (
  <InfoHint label="How the review cost is counted">
    <p>Per changed line: all tokens of a model divided by all lines added and removed in the changes it reviewed.</p>
    <p>Total: the average tokens of one review.</p>
    <p>Cache reads usually cost much less than input, so more tokens do not always mean a higher price.</p>
    <p>This compares cost only, not how many problems a model finds.</p>
  </InfoHint>
);

export function ReviewerComparison({ reviews }: { reviews: readonly PullRequestReview[] }) {
  return (
    <CostPanel title="Which model reviews cheaper?" hint={COUNTING}>
      {(perLine) => {
        const costs = reviewerCosts(reviews, { perLine });
        return (
          <>
            <p className="text-style-caption">{headline(costs, perLine)}</p>
            <ReviewerCosts label="Cost by model" costs={costs} peak={Math.max(...costs.map((cost) => cost.tokens))} />
            <TokenLegend />
          </>
        );
      }}
    </CostPanel>
  );
}

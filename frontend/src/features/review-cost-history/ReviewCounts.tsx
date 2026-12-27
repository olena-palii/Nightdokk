import { reviewCountBars, type PullRequestReview } from '@/domain/reviewCost';
import { ModelCounts } from './ModelCounts';

export function ReviewCounts({ reviews }: { reviews: readonly PullRequestReview[] }) {
  return (
    <ModelCounts
      title="Number of reviews"
      note="How many times each model reviewed a pull request."
      counted="review"
      bars={reviewCountBars(reviews)}
    />
  );
}

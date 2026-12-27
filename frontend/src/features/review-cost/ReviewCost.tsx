import { recentReviews } from '@/domain/reviewCost';
import { TODAY } from '@/domain/today';
import { useInsightsStore } from '@/store/insights';
import { useProjectsStore } from '@/store/projects';
import { EmptyState, Panel } from '@/ui';
import { CostBySize } from './CostBySize';
import { CostHistory } from '@/features/review-cost-history/CostHistory';
import { ReviewCounts } from '@/features/review-cost-history/ReviewCounts';
import { ReviewSummary } from '@/features/review-cost-summary/ReviewSummary';
import { ReviewerComparison } from './ReviewerComparison';

export function ReviewCost() {
  const { pullRequestReviews } = useInsightsStore();
  const { isProjectVisible } = useProjectsStore();
  const reviews = pullRequestReviews.filter((review) => isProjectVisible(review.projectId));
  const recent = recentReviews(reviews, TODAY);
  if (reviews.length === 0) {
    return (
      <Panel>
        <EmptyState>No pull request reviews in the selected projects yet.</EmptyState>
      </Panel>
    );
  }
  return (
    <div className="grid min-w-0 grid-cols-1 gap-4">
      <ReviewSummary reviews={recent} />
      <ReviewerComparison reviews={recent} />
      <div className="grid min-w-0 grid-cols-1 gap-4 xl:grid-cols-2">
        <CostHistory
          title="First reviews"
          note="Tokens of the first review of each pull request."
          reviews={reviews}
          scope="first"
          scaleWith="repeat"
        />
        <CostHistory title="Repeat reviews" note="Tokens of every later review." reviews={reviews} scope="repeat" scaleWith="first" />
        <CostHistory
          title="Whole pull request"
          note="Tokens of all reviews of a pull request together."
          reviews={reviews}
          scope="pull-request"
        />
        <CostHistory title="Steps" note="Steps the model took in each review." reviews={reviews} scope="all" measure="steps" />
        <div className="min-w-0 xl:col-span-2">
          <ReviewCounts reviews={reviews} />
        </div>
      </div>
      <CostBySize reviews={recent} />
    </div>
  );
}

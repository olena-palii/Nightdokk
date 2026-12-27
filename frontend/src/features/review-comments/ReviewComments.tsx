import { commentCountBars, commentRows } from '@/domain/reviewComments';
import { ModelCounts } from '@/features/review-cost-history/ModelCounts';
import { useInsightsStore } from '@/store/insights';
import { useProjectsStore } from '@/store/projects';
import { EmptyState, Panel } from '@/ui';
import { CommentResults } from './CommentResults';

export function ReviewComments() {
  const { pullRequestReviews, reviewComments } = useInsightsStore();
  const { isProjectVisible } = useProjectsStore();
  const comments = reviewComments.filter((entry) => isProjectVisible(entry.projectId));
  if (comments.length === 0) {
    return (
      <Panel>
        <EmptyState>No closed pull requests with a review in the selected projects yet.</EmptyState>
      </Panel>
    );
  }
  return (
    <div className="grid min-w-0 grid-cols-1 gap-4">
      <ModelCounts
        title="Number of comments"
        note="How many comments each model left on a closed pull request."
        counted="comment"
        bars={commentCountBars(comments, pullRequestReviews)}
      />
      <CommentResults rows={commentRows(comments, pullRequestReviews)} />
    </div>
  );
}

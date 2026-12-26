import { costsBySize, RECENT_DAYS, type PullRequestReview } from '@/domain/reviewCost';
import { SIZES } from '@/features/review-cost-parts/groups';
import { CostPanel } from '@/features/review-cost-parts/CostPanel';
import { ReviewerCosts, TokenLegend } from '@/features/review-cost-parts/ReviewerCosts';
import { Panel } from '@/ui';
import { reviewerName } from '@/features/review-cost-parts/reviewers';

function headline(groups: ReturnType<typeof costsBySize>, perLine: boolean): string {
  const all = groups.flatMap(({ size, costs }) => costs.map((cost) => ({ size, ...cost })));
  const busiest = [...all].sort((a, b) => b.reviews - a.reviews).at(0)?.reviewer;
  const own = all.filter((cost) => cost.reviewer === busiest);
  const [first, last] = [own.at(0), own.at(-1)];
  if (!busiest || !first || !last || first === last) return `Too few sizes to compare in the last ${String(RECENT_DAYS)} days.`;
  const more = last.tokens >= first.tokens;
  const times = (more ? last.tokens / first.tokens : first.tokens / last.tokens).toFixed(1);
  const [subject, other] = [SIZES[last.size].name.toLowerCase(), SIZES[first.size].name.toLowerCase()];
  return `In the last ${String(RECENT_DAYS)} days with ${reviewerName(busiest)}, a ${subject} PR took ×${times} ${more ? 'more' : 'fewer'} tokens per ${perLine ? 'line' : 'review'} than a ${other} one.`;
}

function SizeGroups({ reviews, perLine }: { reviews: readonly PullRequestReview[]; perLine: boolean }) {
  const groups = costsBySize(reviews, { perLine });
  const peak = Math.max(...groups.flatMap(({ costs }) => costs.map((cost) => cost.tokens)));
  return (
    <>
      <p className="text-style-caption">{headline(groups, perLine)}</p>
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        {groups.map(({ size, costs }) => (
          <Panel as="section" padding="md" key={size} aria-label={`${SIZES[size].name} PRs`} className="min-w-0 space-y-3">
            <div>
              <h3 className="text-style-title">{SIZES[size].name} PRs</h3>
              <p className="text-style-caption">{SIZES[size].lines}</p>
            </div>
            {costs.length === 0 ? (
              <p className="text-style-caption">No reviews yet.</p>
            ) : (
              <ReviewerCosts label={`Cost of ${size} PRs by model`} costs={costs} peak={peak} perLine={perLine} />
            )}
          </Panel>
        ))}
      </div>
      <TokenLegend />
    </>
  );
}

export function CostBySize({ reviews }: { reviews: readonly PullRequestReview[] }) {
  return (
    <CostPanel title="Do bigger PRs cost more to review?" otherCount="Per review">
      {(perLine) => <SizeGroups reviews={reviews} perLine={perLine} />}
    </CostPanel>
  );
}

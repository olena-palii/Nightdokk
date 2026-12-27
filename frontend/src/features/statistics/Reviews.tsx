import type { ReviewsPart } from '@/domain/route';
import { ReviewComments } from '@/features/review-comments/ReviewComments';
import { ReviewCost } from '@/features/review-cost/ReviewCost';
import { ReviewReports } from '@/features/review-reports/ReviewReports';
import { Tabs, type TabItem } from '@/ui';

const PARTS: readonly TabItem<ReviewsPart>[] = [
  { id: 'findings', label: 'Findings' },
  { id: 'cost', label: 'Cost' },
  { id: 'comments', label: 'Comments' },
];

export function Reviews({ part, onPartChange }: { part: ReviewsPart; onPartChange: (part: ReviewsPart) => void }) {
  return (
    <div className="space-y-4">
      <Tabs label="Review statistics" tabs={PARTS} value={part} onChange={onPartChange} />
      {part === 'findings' ? <ReviewReports /> : null}
      {part === 'cost' ? <ReviewCost /> : null}
      {part === 'comments' ? <ReviewComments /> : null}
    </div>
  );
}

import { useState } from 'react';
import { commentSummary, type CommentRow } from '@/domain/reviewComments';
import { REVIEWERS, type Reviewer } from '@/domain/reviewCost';
import { ChoiceChips } from '@/features/review-cost-parts/ChoiceChips';
import { formatAmount, reviewerName } from '@/features/review-cost-parts/reviewers';
import { EmptyState, Panel } from '@/ui';
import { CommentTable } from './CommentTable';

const TITLE = 'Do the comments get fixed?';

const MODELS: readonly { value: Reviewer | 'all'; label: string }[] = [
  { value: 'all', label: 'All models' },
  ...REVIEWERS.map((reviewer) => ({ value: reviewer, label: reviewerName(reviewer) })),
];

const counted = (count: number) => `${String(count)} ${count === 1 ? 'comment' : 'comments'}`;

function Figure({ name, value, note }: { name: string; value: string; note: string }) {
  return (
    <Panel as="li" padding="sm" aria-label={name} className="min-w-0 space-y-1">
      <h3 className="text-style-overline">{name}</h3>
      <p className="text-style-title tabular-nums">{value}</p>
      <p className="text-style-caption tabular-nums">{note}</p>
    </Panel>
  );
}

export function CommentResults({ rows }: { rows: readonly CommentRow[] }) {
  const [model, setModel] = useState<Reviewer | 'all'>('all');
  const shown = rows.filter((row) => model === 'all' || row.reviewer === model);
  const { comments, tokens, fixed, answered, efficiency, tokensPerComment } = commentSummary(shown);
  return (
    <Panel as="section" aria-label={TITLE} padding="md" className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <h2 className="text-style-heading">{TITLE}</h2>
        <ChoiceChips label="Model that commented" options={MODELS} value={model} onChange={setModel} />
      </div>
      <p className="text-style-caption">What happened to the review comments by the time the pull request was merged or closed.</p>
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Figure
          name="Efficiency"
          value={efficiency === null ? '–' : `${String(Math.round(100 * efficiency))}%`}
          note={`${String(fixed)} fixed of ${String(answered)} answered`}
        />
        <Figure
          name="Tokens per comment"
          value={tokensPerComment === null ? '–' : formatAmount(tokensPerComment)}
          note={`${formatAmount(tokens)} tokens for ${counted(comments)}`}
        />
      </ul>
      {shown.length === 0 ? <EmptyState>No closed pull requests reviewed by this model yet.</EmptyState> : <CommentTable rows={shown} />}
    </Panel>
  );
}

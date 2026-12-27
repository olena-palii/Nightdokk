import { canFixConflict, prProblems } from '@/domain/format';

import type { PullRequestSummary, ReportBlock } from '@/domain/types';
import { Button, TextArea } from '@/ui';
import { PrProblems } from './PrProblems';
import type { PrDecision } from '@/store/runs';

interface PrReviewActionsProps {
  pr: PullRequestSummary;
  base: string;
  blocks: readonly ReportBlock[];
  mode: 'details' | 'full';
  comment: string;
  onCommentChange: (comment: string) => void;
  onDecide: (decision: PrDecision) => void;
}

export function changesRequested(pr: PullRequestSummary, base: string, message: string): PrDecision {
  const request = canFixConflict(pr) ? `Merge ${base} and resolve the conflict` : '';
  return { kind: 'changes_requested', comment: [request, message].filter(Boolean).join('.\n') };
}

export function conflictFix(pr: PullRequestSummary, base: string, blocks: readonly ReportBlock[], comment: string): PrDecision | null {
  if (!canFixConflict(pr)) return null;
  return changesRequested(pr, base, [...choiceSelections(blocks), comment.trim()].filter(Boolean).join('\n'));
}

export function conflictFixLabel(blocks: readonly ReportBlock[], comment: string): string {
  const chosen = blocks.flatMap((block) => (block.kind === 'choices' && block.selected ? [block.selected] : []));
  const options = chosen.length > 0 && `${chosen.length === 1 ? 'option' : 'options'} ${chosen.join(', ')}`;
  const extras = [options, comment.trim() && 'your comment'].filter(Boolean).join(' and ');
  return extras ? `Fix conflict with ${extras}` : 'Fix conflict';
}

function choiceSelections(blocks: readonly ReportBlock[]): string[] {
  return blocks.flatMap((block) =>
    block.kind === 'choices' && block.selected ? [`${block.title} — ${block.selected} · ${block.options[block.selected].label}`] : [],
  );
}

function ReviewForm({
  pr,
  base,
  fix,
  selections,
  details,
  comment,
  onCommentChange,
  onDecide,
}: {
  pr: PullRequestSummary;
  base: string;
  fix: PrDecision | null;
  comment: string;
  onCommentChange: (comment: string) => void;
  selections: string[];
  details: boolean;
  onDecide: (decision: PrDecision) => void;
}) {
  const message = [...selections, comment.trim()].filter(Boolean).join('\n');
  const size = details ? 'sm' : 'md';
  return (
    <div className={details ? 'flex flex-col gap-2' : 'flex flex-wrap items-center gap-2'}>
      {selections.map((selection) => (
        <p key={selection} className="basis-full rounded-panel bg-accent-soft p-2 text-style-label">
          {selection}
        </p>
      ))}
      <TextArea
        aria-label="Review comment"
        placeholder={
          fix || selections.length ? 'Add instructions for the agent (optional)…' : 'What should change? Needed to request changes.'
        }
        rows={details ? 2 : 1}
        className={details ? undefined : 'min-w-0 flex-[1_1_18rem] [field-sizing:content] max-h-36'}
        value={comment}
        onChange={(event) => onCommentChange(event.target.value)}
      />
      <div className={'order-first flex flex-wrap gap-2'}>
        {fix && (
          <Button variant="primary" size={size} onClick={() => onDecide(fix)}>
            Fix conflict
          </Button>
        )}
        {!pr.conflict && (
          <Button
            variant="success"
            size={size}
            disabled={pr.state !== 'open' || pr.unavailableReason !== null}
            onClick={() => onDecide({ kind: 'approved' })}>
            Approve &amp; merge
          </Button>
        )}
        <Button variant="secondary" size={size} disabled={!message} onClick={() => onDecide(changesRequested(pr, base, message))}>
          Request changes
        </Button>
      </div>
    </div>
  );
}

export function PrReviewActions({ pr, base, blocks, mode, comment, onCommentChange, onDecide }: PrReviewActionsProps) {
  const details = mode === 'details';
  const problems = prProblems(pr);

  const awaitingReview = pr.review === 'awaiting_you';
  if (details && !awaitingReview && !problems.length) return null;

  return (
    <div className={details ? 'space-y-2 border-b border-divider px-4 py-3' : 'space-y-2'}>
      {awaitingReview && (
        <ReviewForm
          pr={pr}
          base={base}
          fix={conflictFix(pr, base, blocks, comment)}
          selections={choiceSelections(blocks)}
          details={details}
          comment={comment}
          onCommentChange={onCommentChange}
          onDecide={onDecide}
        />
      )}
      <PrProblems problems={problems} />
    </div>
  );
}

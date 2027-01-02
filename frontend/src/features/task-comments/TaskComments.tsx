import { useState } from 'react';
import { formatAgo } from '@/domain/format';
import type { TaskComment, TaskCommentKind, Ticket } from '@/domain/types';
import { LinkedMarkdown, useDesignReference } from '@/features/linked-text/LinkedMarkdown';
import { useBoardsStore } from '@/store/boards';
import { AgentIcon, AutoGrowTextArea, Badge, Button, Chip, EmptyState, HumanIcon, cx, focusRing, type StatusTone } from '@/ui';

const KINDS: Record<TaskCommentKind, { label: string; hint: string; tone: StatusTone }> = {
  note: { label: 'Comment', hint: 'Anything about it.', tone: 'quiet' },
  learned: { label: 'Learned', hint: 'Something worth knowing in later tasks.', tone: 'run' },
  must_check: { label: 'Must check', hint: 'Stays on the board until you mark it as checked.', tone: 'danger' },
};
const KIND_ORDER: readonly TaskCommentKind[] = ['note', 'learned', 'must_check'];

const ME = 'You';

function AuthorFace({ author }: { author: string }) {
  return author === ME ? <HumanIcon /> : <AgentIcon />;
}

function CommentForm({ ticketId }: { ticketId: string }) {
  const { addTicketComment } = useBoardsStore();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<TaskCommentKind>('note');
  const [draft, setDraft] = useState('');
  const reset = () => {
    setOpen(false);
    setDraft('');
    setKind('note');
  };
  return (
    <form
      aria-label="New comment"
      className="flex items-start gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (!draft.trim()) return;
        addTicketComment(ticketId, kind, draft);
        reset();
      }}>
      <AuthorFace author={ME} />
      <div className="min-w-0 flex-1 space-y-2">
        <AutoGrowTextArea
          aria-label="Comment text"
          placeholder={open ? KINDS[kind].hint : 'Add a comment…'}
          rows={open ? 3 : 1}
          value={draft}
          onFocus={() => setOpen(true)}
          onChange={(event) => setDraft(event.target.value)}
          className="block w-full"
        />
        {open ? (
          <div className="flex flex-wrap items-center gap-2">
            <div role="group" aria-label="Type of the comment" className="flex flex-wrap gap-1.5">
              {KIND_ORDER.map((option) => (
                <Chip key={option} selected={option === kind} onClick={() => setKind(option)}>
                  {KINDS[option].label}
                </Chip>
              ))}
            </div>
            <div className="ml-auto flex gap-2">
              <Button size="sm" variant="ghost" onClick={reset}>
                Cancel
              </Button>
              <Button type="submit" size="sm" variant="primary" disabled={!draft.trim()}>
                Add comment
              </Button>
            </div>
          </div>
        ) : null}
      </div>
    </form>
  );
}

function CommentAction({ onClick, children }: { onClick: () => void; children: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cx('touch-target relative mt-1 cursor-pointer text-style-label text-text-secondary hover:underline', focusRing)}>
      {children}
    </button>
  );
}

interface CommentRowProps {
  comment: TaskComment;
  onCheck: (checked: boolean) => void;
  onDelete: () => void;
}

function CommentRow({ comment, onCheck, onDelete }: CommentRowProps) {
  const routeOf = useDesignReference();
  const { label, tone } = KINDS[comment.kind];
  const checked = comment.checked ?? false;
  return (
    <li className="flex items-start gap-3">
      <AuthorFace author={comment.author} />
      <div className="min-w-0 flex-1 space-y-0.5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-style-caption">
          <strong className="text-style-label font-semibold text-heading">{comment.author}</strong>
          <span>{formatAgo(comment.createdMinAgo)}</span>
          {comment.kind === 'note' ? null : <Badge tone={checked ? 'done' : tone}>{checked ? 'Checked' : label}</Badge>}
        </div>
        <div className="text-style-body">
          <LinkedMarkdown keepLines routeOf={routeOf}>
            {comment.text}
          </LinkedMarkdown>
        </div>
        <div className="flex flex-wrap gap-x-4">
          {comment.kind === 'must_check' ? (
            <CommentAction onClick={() => onCheck(!checked)}>{checked ? 'Check again' : 'Mark as checked'}</CommentAction>
          ) : null}
          {comment.author === ME ? <CommentAction onClick={onDelete}>Delete</CommentAction> : null}
        </div>
      </div>
    </li>
  );
}

export function TaskComments({ ticket }: { ticket: Ticket }) {
  const { setCommentChecked, removeTicketComment } = useBoardsStore();
  const comments = ticket.comments ?? [];
  return (
    <div className="space-y-5">
      <CommentForm ticketId={ticket.id} />
      {comments.length === 0 ? (
        <EmptyState>No comments yet.</EmptyState>
      ) : (
        <ul aria-label="Comments" className="space-y-5">
          {comments.map((comment) => (
            <CommentRow
              key={comment.id}
              comment={comment}
              onCheck={(checked) => setCommentChecked(ticket.id, comment.id, checked)}
              onDelete={() => removeTicketComment(ticket.id, comment.id)}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

import { Circle, CircleAlert, CircleCheck, CircleDashed, CircleDot, type LucideIcon } from 'lucide-react';
import type { BoardColumn, IssueRecord } from '@/domain/types';
import { COLUMN_LABELS } from '@/features/board-columns/columns';
import { InProgressIcon, cx } from '@/ui';

type Status = BoardColumn | IssueRecord['state'];

const LOOKS: Record<Status, { label: string; icon: LucideIcon; look: string }> = {
  backlog: { label: COLUMN_LABELS.backlog, icon: CircleDashed, look: 'text-text-muted' },
  ready: { label: COLUMN_LABELS.ready, icon: Circle, look: 'text-text-secondary' },
  doing: { label: COLUMN_LABELS.doing, icon: InProgressIcon, look: 'text-info-text' },
  review: { label: COLUMN_LABELS.review, icon: CircleDot, look: 'text-review-text' },
  done: { label: COLUMN_LABELS.done, icon: CircleCheck, look: 'text-success-text' },
  open: { label: 'Open', icon: CircleAlert, look: 'text-attention-text' },
  resolved: { label: 'Resolved', icon: CircleCheck, look: 'text-success-text' },
};

export function StatusLabel({ status }: { status: Status }) {
  const { label, icon: Icon, look } = LOOKS[status];
  return (
    <span title={label} className={cx('relative inline-flex items-center gap-1.5 whitespace-nowrap', look)}>
      <Icon size={17} strokeWidth={1.5} aria-hidden className="shrink-0" />
      <span className={cx('sr-only text-style-caption @md:not-sr-only', look)}>{label}</span>
    </span>
  );
}

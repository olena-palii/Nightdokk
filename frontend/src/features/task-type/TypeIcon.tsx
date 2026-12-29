import { Bookmark, Bug, Hammer, type LucideIcon } from 'lucide-react';
import type { TicketType } from '@/domain/types';
import { cx } from '@/ui';

const LOOKS: Record<TicketType, { label: string; icon: LucideIcon; look: string }> = {
  story: { label: 'Story', icon: Bookmark, look: 'bg-success-soft text-success-text' },
  task: { label: 'Task', icon: Hammer, look: 'bg-info-soft text-info-text' },
  bug: { label: 'Bug', icon: Bug, look: 'bg-danger-soft text-danger-text' },
};

export function TypeIcon({ type = 'task', className }: { type?: TicketType | undefined; className?: string }) {
  const { label, icon: Icon, look } = LOOKS[type];
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className={cx('inline-grid size-5.5 shrink-0 place-items-center rounded-badge', look, className)}>
      <Icon size={14} aria-hidden />
    </span>
  );
}

import { formatRoute } from '@/domain/route';
import type { Ticket } from '@/domain/types';
import { cx, focusRing } from '@/ui';
import { TypeIcon } from './TypeIcon';

export function ParentName({ parent }: { parent: Ticket | undefined }) {
  if (!parent) return null;
  return (
    <span title={parent.title} className="flex items-start gap-1.5 text-style-caption text-text-faint">
      <TypeIcon type={parent.type} />
      <span className="line-clamp-2 min-w-0 wrap-anywhere">{parent.title}</span>
    </span>
  );
}

export function ParentLink({ parent }: { parent: Ticket }) {
  return (
    <a
      href={formatRoute({ page: 'task', taskId: parent.id })}
      title={`${parent.key} ${parent.title}`}
      className={cx('flex min-w-0 items-start gap-1.5 text-style-body text-text! hover:underline', focusRing)}>
      <TypeIcon type={parent.type} />
      <span className="line-clamp-2 min-w-0 wrap-anywhere">{parent.title}</span>
    </a>
  );
}

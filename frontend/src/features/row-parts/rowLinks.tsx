import type { MouseEvent, ReactNode } from 'react';
import { formatRoute } from '@/domain/route';
import { useBoardsStore } from '@/store/boards';
import { cx, focusRing } from '@/ui';

const quietLink = cx(
  'group/link shrink-0 cursor-pointer align-middle whitespace-nowrap text-style-caption hover:text-heading hover:underline',
  focusRing,
);
const strongLink = cx('shrink-0 cursor-pointer whitespace-nowrap text-style-caption text-accent-text! hover:underline', focusRing);

export function RowLink({
  onClick,
  title,
  strong = false,
  children,
}: {
  onClick: () => void;
  title?: string;
  strong?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      title={title}
      className={strong ? strongLink : quietLink}
      onClick={(event: MouseEvent) => {
        event.stopPropagation();
        onClick();
      }}>
      {children}
    </button>
  );
}

export function TaskKeyLink({ taskId }: { taskId: string }) {
  const { tasks, stories } = useBoardsStore();
  const task = tasks.find(({ id }) => id === taskId);
  const boardId = stories.find(({ id }) => id === task?.storyId)?.boardId;
  if (!task || !boardId) return null;
  return (
    <a
      href={formatRoute({ page: 'boards', boardId, taskId })}
      title={task.title}
      className={strongLink}
      onClick={(event) => event.stopPropagation()}>
      {task.key}
    </a>
  );
}

import { formatRoute } from '@/domain/route';
import { useBoardsStore } from '@/store/boards';
import { strongLink } from './RowLink';

export function TaskKeyLink({ taskId }: { taskId: string }) {
  const { tickets } = useBoardsStore();
  const task = tickets.find(({ id }) => id === taskId);
  if (!task) return null;
  return (
    <a
      href={formatRoute({ page: 'boards', boardId: task.boardId, taskId })}
      title={task.title}
      className={strongLink}
      onClick={(event) => event.stopPropagation()}>
      {task.key}
    </a>
  );
}

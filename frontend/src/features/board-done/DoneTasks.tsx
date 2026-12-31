import type { BoardTask } from '@/domain/types';
import { ItemKey } from '@/features/item-keys/ItemKey';
import { TypeIcon } from '@/features/task-type/TypeIcon';
import { cx, focusRing } from '@/ui';

interface DoneTask {
  task: BoardTask;
  onOpenDetails: () => void;
}

export function DoneTasks({ items }: { items: readonly DoneTask[] }) {
  return (
    <ul
      aria-label="Done tasks"
      className="grid gap-x-6 border-b border-divider px-4 py-2 @min-[40rem]:grid-cols-2 @min-[70rem]:grid-cols-3">
      {items.map(({ task, onOpenDetails }) => (
        <li key={task.id} className="flex min-h-9 min-w-0 items-center gap-1.5">
          <TypeIcon type={task.type} />
          <ItemKey value={task.key} />
          <button
            type="button"
            title={task.title}
            onClick={onOpenDetails}
            className={cx('min-w-0 cursor-pointer truncate text-left text-style-body hover:underline', focusRing)}>
            {task.title}
          </button>
        </li>
      ))}
    </ul>
  );
}

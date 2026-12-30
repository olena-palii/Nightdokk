import type { BoardColumn, BoardTask, Story } from '@/domain/types';
import type { TaskCardProps } from '@/features/task-card/TaskCard';
import { TaskLabels, TaskOwner } from '@/features/task-card/TaskCard';
import { COLUMN_LABELS, ColumnName } from '@/features/board-columns/columns';
import type { BoardLayoutProps } from '@/features/board-layouts/layout';
import { TypeIcon } from '@/features/task-type/TypeIcon';
import { StoryName } from '@/features/task-type/StoryName';
import { ItemKey } from '@/features/item-keys/ItemKey';
import { PriorityPicker } from '@/features/task-priority/PriorityPicker';
import { Panel, Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow, cx, focusRing } from '@/ui';

const ACTIVE_FIRST: readonly BoardColumn[] = ['review', 'doing', 'ready', 'backlog', 'done'];
const STACKED_CELL = '@max-[40rem]:w-full @max-[40rem]:pl-cell-edge @max-[40rem]:pt-0';
const WIDE_ONLY = 'hidden @min-[56rem]:table-cell';

type ListedTask = Omit<TaskCardProps, 'isDragging' | 'onDragPress'>;

function ListRow({ item, storyTitle }: { item: ListedTask; storyTitle: string | undefined }) {
  const { task, column } = item;
  return (
    <TableRow className="@max-[40rem]:flex @max-[40rem]:flex-wrap @max-[40rem]:items-center">
      <TableCell className="whitespace-nowrap @min-[40rem]:w-px">
        <span className="flex items-center gap-1.5">
          <TypeIcon type={task.type} />
          <ItemKey value={task.key} />
        </span>
      </TableCell>
      <TableCell className="whitespace-nowrap @min-[40rem]:w-px">
        <PriorityPicker priority={task.priority} taskTitle={task.title} onChange={item.onPriorityChange} />
      </TableCell>
      <TableCell className={STACKED_CELL}>
        <button
          type="button"
          onClick={item.onOpenDetails}
          className={cx('block cursor-pointer text-left font-medium wrap-anywhere text-heading hover:underline', focusRing)}>
          {task.title}
        </button>
        <StoryName title={storyTitle} />
      </TableCell>
      <TableCell className={WIDE_ONLY}>
        <TaskLabels {...item} />
      </TableCell>
      <TableCell className={cx('whitespace-nowrap @min-[40rem]:w-px', STACKED_CELL)}>
        <span className="flex items-center gap-2">
          <TaskOwner
            task={task}
            run={item.run}
            column={column}
            onAssign={item.onAssign}
            onOpenRun={item.onOpenRun}
            onStart={item.onStart}
          />
        </span>
      </TableCell>
    </TableRow>
  );
}

export function BoardList({
  visibleTasks,
  storyById,
  tasksInColumn,
  getCardProps,
}: Pick<BoardLayoutProps, 'visibleTasks' | 'tasksInColumn'> & {
  storyById: ReadonlyMap<string | null, Story>;
  getCardProps: (task: BoardTask) => ListedTask;
}) {
  const groups = ACTIVE_FIRST.map((column) => ({ column, tasks: tasksInColumn(visibleTasks, column) })).filter(
    ({ tasks }) => tasks.length > 0,
  );
  return (
    <Panel className="overflow-x-clip">
      <Table>
        <caption className="sr-only">Tasks of the board</caption>
        <TableHead className="@max-[40rem]:hidden">
          <TableHeaderCell>Key</TableHeaderCell>
          <TableHeaderCell>Priority</TableHeaderCell>
          <TableHeaderCell>Task</TableHeaderCell>
          <TableHeaderCell className={WIDE_ONLY}>Labels</TableHeaderCell>
          <TableHeaderCell>Who</TableHeaderCell>
        </TableHead>
        {groups.map(({ column, tasks }) => (
          <TableBody key={column}>
            <tr className="bg-surface-muted @max-[40rem]:flex">
              <th scope="rowgroup" colSpan={5} aria-label={COLUMN_LABELS[column]} className="px-cell-edge py-2 text-left">
                <span className="inline-flex items-center gap-2">
                  <ColumnName column={column} />
                  <span className="text-style-caption tabular-nums">{tasks.length}</span>
                </span>
              </th>
            </tr>
            {tasks.map((task) => (
              <ListRow key={task.id} item={getCardProps(task)} storyTitle={storyById.get(task.storyId)?.title} />
            ))}
          </TableBody>
        ))}
      </Table>
    </Panel>
  );
}

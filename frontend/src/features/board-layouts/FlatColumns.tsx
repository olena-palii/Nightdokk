import { boardColumns, type Story } from '@/domain/types';
import { COLUMN_LABELS, ColumnName } from '@/features/board-columns/columns';
import { cx, Panel } from '@/ui';
import type { BoardLayoutProps } from './layout';

export function FlatColumns({
  visibleTasks,
  storyById,
  tasksInColumn,
  columnDropProps,
  renderCard,
}: Omit<BoardLayoutProps, 'columnOf'> & { storyById: ReadonlyMap<string | null, Story> }) {
  return (
    <div className="grid grid-cols-1 gap-3 @min-[56rem]:grid-cols-5 @min-[56rem]:gap-1.5 xl:gap-3">
      {boardColumns.map((column) => {
        const columnTasks = tasksInColumn(visibleTasks, column);
        const { isDropTarget, attributes } = columnDropProps(column);

        return (
          <Panel
            as="section"
            key={column}
            aria-label={`All tasks ${COLUMN_LABELS[column]}`}
            {...attributes}
            className={cx(
              'flex min-h-10 @min-[56rem]:min-h-48 flex-col gap-2 bg-surface-subtle/60 px-2.5 pb-2.5 transition-colors @min-[56rem]:px-1 @min-[56rem]:pb-1 xl:px-2.5 xl:pb-2.5',
              isDropTarget && 'bg-highlight/50 ring-1 ring-inset ring-highlight-border',
            )}>
            <header className="sticky top-0 z-(--layer-sticky) flex items-center justify-between gap-2 border-b border-divider/70 bg-surface-subtle px-1 pt-2.5 pb-2 @min-[56rem]:pt-1.5 xl:pt-2.5">
              <ColumnName column={column} />
              <span className="text-style-caption tabular-nums">{columnTasks.length}</span>
            </header>

            <div className="flex flex-col gap-2">
              {columnTasks.length === 0 ? (
                <p className="py-6 text-center text-style-caption text-text-faint">Empty</p>
              ) : (
                columnTasks.map((task) => renderCard(task, storyById.get(task.parentId)?.title))
              )}
            </div>
          </Panel>
        );
      })}
    </div>
  );
}

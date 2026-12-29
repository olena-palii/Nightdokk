import type { BoardColumn, BoardTask } from '@/domain/types';
import { cx, type MeterSegment } from '@/ui';

export const COLUMN_LABELS: Record<BoardColumn, string> = {
  backlog: 'Waiting',
  ready: 'Ready',
  doing: 'Doing',
  review: 'Review',
  done: 'Done',
};

const COLUMN_DOT_CLASS: Record<BoardColumn, string> = {
  backlog: 'bar-empty',
  ready: 'bar-neutral',
  doing: 'bar-info',
  review: 'bar-review',
  done: 'bar-success',
};

export function buildProgressSegments(items: readonly BoardTask[], columnOf: (task: BoardTask) => BoardColumn): MeterSegment[] {
  return [
    {
      id: 'done',
      label: COLUMN_LABELS.done,
      count: items.filter((task) => columnOf(task) === 'done').length,
      tone: 'progress-done',
    },
    {
      id: 'review',
      label: COLUMN_LABELS.review,
      count: items.filter((task) => columnOf(task) === 'review').length,
      tone: 'progress-review',
    },
    {
      id: 'doing',
      label: COLUMN_LABELS.doing,
      count: items.filter((task) => columnOf(task) === 'doing').length,
      tone: 'progress-doing',
    },
    {
      id: 'ready',
      label: COLUMN_LABELS.ready,
      count: items.filter((task) => columnOf(task) === 'ready').length,
      tone: 'progress-ready',
    },
  ];
}

export function ColumnMark({ column }: { column: BoardColumn }) {
  return <span aria-hidden="true" className={cx('chart-swatch', COLUMN_DOT_CLASS[column])} />;
}

export function ColumnName({ column }: { column: BoardColumn }) {
  return (
    <span className="inline-flex items-center gap-2 text-style-overline">
      <ColumnMark column={column} />
      <span>{COLUMN_LABELS[column]}</span>
    </span>
  );
}

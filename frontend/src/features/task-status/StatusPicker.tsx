import type { BoardColumn } from '@/domain/types';
import { COLUMN_LABELS, ColumnMark } from '@/features/board-columns/columns';
import { QuietValue, Select } from '@/ui';

const ORDER: readonly BoardColumn[] = ['backlog', 'ready', 'doing', 'review', 'done'];

export interface StatusPickerProps {
  column: BoardColumn;
  moveTargets: readonly BoardColumn[];
  taskTitle: string;
  onMove: (column: BoardColumn) => void;
}

export function StatusPicker({ column, moveTargets, taskTitle, onMove }: StatusPickerProps) {
  if (moveTargets.length === 0) return <QuietValue icon={<ColumnMark column={column} />} label={COLUMN_LABELS[column]} />;
  return (
    <Select
      variant="quiet"
      aria-label={`Status of ${taskTitle}`}
      value={column}
      options={ORDER.filter((value) => value === column || moveTargets.includes(value)).map((value) => ({
        value,
        label: COLUMN_LABELS[value],
        icon: <ColumnMark column={value} />,
      }))}
      onChange={onMove}
      className="shrink-0"
    />
  );
}

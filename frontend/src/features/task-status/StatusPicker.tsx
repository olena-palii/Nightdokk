import type { BoardColumn } from '@/domain/types';
import { COLUMN_LABELS, ColumnMark } from '@/features/board-columns/columns';
import { QuietValue, Select } from '@/ui';

const ORDER: readonly BoardColumn[] = ['backlog', 'ready', 'doing', 'review', 'done'];

const WONT_DO = 'wont_do';

export interface StatusPickerProps {
  column: BoardColumn;
  moveTargets: readonly BoardColumn[];
  taskTitle: string;
  onMove: (column: BoardColumn) => void;
  onWontDo?: () => void;
}

export function StatusPicker({ column, moveTargets, taskTitle, onMove, onWontDo }: StatusPickerProps) {
  if (moveTargets.length === 0 && !onWontDo) return <QuietValue icon={<ColumnMark column={column} />} label={COLUMN_LABELS[column]} />;
  const columns = ORDER.filter((value) => value === column || moveTargets.includes(value)).map((value) => ({
    value,
    label: COLUMN_LABELS[value],
    icon: <ColumnMark column={value} />,
  }));
  const wontDo = { value: WONT_DO, label: "Won't do", icon: <ColumnMark column="done" /> } as const;
  return (
    <Select<BoardColumn | typeof WONT_DO>
      variant="quiet"
      aria-label={`Status of ${taskTitle}`}
      value={column}
      options={onWontDo ? [...columns, wontDo] : columns}
      onChange={(value) => (value === WONT_DO ? onWontDo?.() : onMove(value))}
      className="shrink-0"
    />
  );
}

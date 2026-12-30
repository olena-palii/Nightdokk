import type { BoardColumn, Ticket } from '@/domain/types';
import { COLUMN_LABELS, ColumnMark } from '@/features/board-columns/columns';
import { StatusHistory } from './StatusHistory';

function Status({ column }: { column: BoardColumn }) {
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <ColumnMark column={column} />
      {COLUMN_LABELS[column]}
    </span>
  );
}

export function TicketHistory({ ticket: { history = [] } }: { ticket: Ticket }) {
  return (
    <StatusHistory
      rows={history.map((entry) => ({ ...entry, from: entry.from && <Status column={entry.from} />, to: <Status column={entry.to} /> }))}
    />
  );
}

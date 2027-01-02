import { designOfStory } from '@/domain/designStories';
import type { BoardColumn, Ticket } from '@/domain/types';
import { COLUMN_LABELS, ColumnMark } from '@/features/board-columns/columns';
import { useDesignsStore } from '@/store/designs';
import { DesignAnswers } from './DesignAnswers';
import { StatusHistory } from './StatusHistory';

function Status({ column }: { column: BoardColumn }) {
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <ColumnMark column={column} />
      {COLUMN_LABELS[column]}
    </span>
  );
}

function useAnswers(ticket: Ticket) {
  const { designs } = useDesignsStore();
  return designOfStory(ticket, designs)?.answers ?? [];
}

export function useHistoryCount(ticket: Ticket): number {
  return (ticket.history?.length ?? 0) + useAnswers(ticket).length;
}

export function TicketHistory({ ticket }: { ticket: Ticket }) {
  const answers = useAnswers(ticket);
  return (
    <div className="space-y-2.5">
      {answers.length > 0 ? <DesignAnswers answers={answers} /> : null}
      <StatusHistory entries={ticket.history ?? []} renderStatus={(column) => <Status column={column} />} />
    </div>
  );
}

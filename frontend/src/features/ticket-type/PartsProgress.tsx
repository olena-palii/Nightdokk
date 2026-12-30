import type { Ticket } from '@/domain/types';
import { buildProgressSegments } from '@/features/board-columns/columns';
import { useTicketBook } from '@/features/ticket-book/useTicketBook';
import { SegmentedMeter } from '@/ui';

export function PartsProgress({ ticket }: { ticket: Ticket }) {
  const { partsOf, columnOf, isDone } = useTicketBook();
  const parts = partsOf(ticket);
  const done = parts.filter(isDone).length;
  if (parts.length === 0) return <span className="text-style-caption">No parts yet</span>;
  return (
    <span className="flex items-center gap-2.5">
      <span className="w-24 min-w-0 shrink">
        <SegmentedMeter
          segments={buildProgressSegments(parts, columnOf)}
          total={parts.length}
          valueNow={Math.round((done / parts.length) * 100)}
          label={`${ticket.title} progress`}
        />
      </span>
      <span className="shrink-0 whitespace-nowrap text-style-caption tabular-nums">
        {done}/{parts.length} done
      </span>
    </span>
  );
}

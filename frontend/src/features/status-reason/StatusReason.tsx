import { ALLOWED, needsYourPermission, statusReasons } from '@/domain/statusReason';
import type { Run, Ticket } from '@/domain/types';
import { momentLabel } from '@/features/design-parts/labels';
import { useTicketBook } from '@/features/ticket-book/useTicketBook';
import { useBoardsStore } from '@/store/boards';
import { Button } from '@/ui';

export function StatusReason({ ticket, run }: { ticket: Ticket; run: Run | null }) {
  const { allowRun } = useBoardsStore();
  const book = useTicketBook();
  const reasons = statusReasons(ticket, run, book);
  const at = reasons.includes(ALLOWED) ? undefined : ticket.history?.at(-1)?.at;
  return (
    <div
      role="group"
      aria-label="Why it has this status"
      className="flex basis-full flex-wrap items-center gap-x-3 gap-y-1 text-style-caption">
      <span className="wrap-anywhere">
        <span className="text-text-secondary">{reasons.join('. ')}</span>
        {at ? ` · ${momentLabel(at)}` : null}
      </span>
      {needsYourPermission(ticket, run) ? (
        <Button size="sm" onClick={() => allowRun(ticket.id)}>
          Allow a new run
        </Button>
      ) : null}
    </div>
  );
}

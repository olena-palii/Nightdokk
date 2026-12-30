import { useRef, useState } from 'react';
import { TITLE_MAX } from '@/domain/tickets';
import type { Ticket } from '@/domain/types';
import { useBoardsStore } from '@/store/boards';
import { AutoGrowTextArea, cx, focusRing } from '@/ui';

const TITLE_FONT = 'text-(length:--token-size-title) leading-7 font-(--token-weight-title)';
const HEADING_FONT = 'text-(length:--token-size-heading) leading-6 font-semibold';

export function TaskTitle({ ticket, level }: { ticket: Ticket; level: 1 | 2 }) {
  const { renameTicket } = useBoardsStore();
  const [draft, setDraft] = useState<string | null>(null);
  const cancelled = useRef(false);
  const Title = level === 1 ? 'h1' : 'h2';
  const look = level === 1 ? 'text-style-title' : 'text-style-heading';

  if (draft === null) {
    return (
      <Title className={look}>
        <button
          type="button"
          title="Rename"
          onClick={() => {
            cancelled.current = false;
            setDraft(ticket.title);
          }}
          className={cx(
            '-mx-2 max-w-[calc(100%+1rem)] cursor-text rounded-control border border-transparent px-2 py-1 text-left font-[inherit] wrap-anywhere text-inherit',
            'hover:border-border-strong',
            focusRing,
          )}>
          {ticket.title}
        </button>
      </Title>
    );
  }
  return (
    <AutoGrowTextArea
      autoFocus
      aria-label="Name"
      title="Enter saves, Escape cancels"
      maxLength={TITLE_MAX}
      value={draft}
      onChange={(event) => setDraft(event.target.value.replace(/\s*\n\s*/g, ' '))}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing || (event.key !== 'Enter' && event.key !== 'Escape')) return;
        event.preventDefault();
        event.stopPropagation();
        cancelled.current = event.key === 'Escape';
        event.currentTarget.blur();
      }}
      onBlur={() => {
        if (!cancelled.current) renameTicket(ticket.id, draft);
        setDraft(null);
      }}
      className={cx('-mx-2 block w-[calc(100%+1rem)] px-2! py-1!', level === 1 ? TITLE_FONT : HEADING_FONT)}
    />
  );
}

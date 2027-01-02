import { useState, type ReactNode } from 'react';
import { descriptionOf } from '@/domain/tickets';
import type { Ticket } from '@/domain/types';
import { LinkedMarkdown, useDesignReference } from '@/features/linked-text/LinkedMarkdown';
import { useBoardsStore } from '@/store/boards';
import { AutoGrowTextArea, Button, cx, focusRing } from '@/ui';

function EditOnClick({ label, onEdit, children }: { label: string; onEdit: () => void; children: ReactNode }) {
  return (
    <div
      className="relative -mx-2 cursor-text rounded-control border border-transparent px-2 py-1 text-style-body [&_h3]:text-(length:--token-size-body) hover:border-border-strong"
      onClick={(event) => {
        const onControl = event.target instanceof Element && event.target.closest('a, button') !== null;
        if (!onControl && (window.getSelection()?.isCollapsed ?? true)) onEdit();
      }}>
      <button
        type="button"
        aria-label={label}
        onClick={onEdit}
        className={cx('pointer-events-none absolute inset-0 rounded-control', focusRing)}
      />
      {children}
    </div>
  );
}

export function TaskDescription({ ticket }: { ticket: Ticket }) {
  const { describeTicket } = useBoardsStore();
  const routeOf = useDesignReference();
  const [draft, setDraft] = useState<string | null>(null);
  const description = descriptionOf(ticket);

  return (
    <section aria-label="Description" className="space-y-1">
      <h3 className="text-style-heading">Description</h3>
      {draft === null ? (
        <EditOnClick label={description ? 'Edit description' : 'Add description'} onEdit={() => setDraft(description)}>
          {description ? (
            <LinkedMarkdown keepLines routeOf={routeOf}>
              {description}
            </LinkedMarkdown>
          ) : (
            <p className="text-style-body text-text-muted">Add a description…</p>
          )}
        </EditOnClick>
      ) : (
        <form
          className="space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            describeTicket(ticket.id, draft);
            setDraft(null);
          }}>
          <AutoGrowTextArea
            autoFocus
            aria-label="Description text"
            placeholder="What to do, and how to tell that it is done. Markdown works, and ## starts a section."
            rows={5}
            maxRows={18}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }}
            className="-mx-2 block w-[calc(100%+1rem)]"
          />
          <div className="flex justify-end gap-2">
            <Button type="button" size="sm" variant="ghost" onClick={() => setDraft(null)}>
              Cancel
            </Button>
            <Button type="submit" size="sm" variant="primary">
              Save
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}

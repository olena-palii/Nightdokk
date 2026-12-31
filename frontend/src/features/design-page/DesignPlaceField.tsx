import { useState } from 'react';
import { isClosed, type Design } from '@/domain/designs';
import { formatRoute, type PrototypeRoute } from '@/domain/route';
import { KeyForm } from '@/features/item-keys/KeyForm';
import { useBoardsStore } from '@/store/boards';
import { useDesignsStore } from '@/store/designs';
import { Button, cx, focusRing } from '@/ui';

function usePlace({ place }: Design): { label: string; name: string; route: PrototypeRoute } | null {
  const { boards, tickets } = useBoardsStore();
  if (place?.kind === 'board') {
    const board = boards.find(({ id }) => id === place.id);
    return board ? { label: 'Board', name: `${board.key} ${board.name}`, route: { page: 'boards', boardId: board.id } } : null;
  }
  const ticket = tickets.find(({ id }) => id === place?.id);
  return ticket ? { label: 'Ticket', name: `${ticket.key} ${ticket.title}`, route: { page: 'task', taskId: ticket.id } } : null;
}

export function DesignPlaceField({ design }: { design: Design }) {
  const { placeDesign } = useDesignsStore();
  const [changing, setChanging] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const place = usePlace(design);
  const toggle = () => {
    setChanging(!changing);
    setRefusal(null);
  };
  const save = (key: string) => {
    const refused = placeDesign(design.id, key);
    setRefusal(refused);
    if (refused === null) setChanging(false);
    return refused === null;
  };
  return (
    <div role="group" aria-label="Place of the design" className="space-y-2 text-style-caption">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {place ? (
          <span className="wrap-anywhere">
            {place.label}:{' '}
            <a href={formatRoute(place.route)} className={cx('text-accent-text! hover:underline', focusRing)}>
              {place.name}
            </a>
          </span>
        ) : (
          <span>No board or ticket yet</span>
        )}
        {isClosed(design) ? null : (
          <Button size="sm" variant="ghost" aria-expanded={changing} onClick={toggle}>
            {place ? 'Change place' : 'Choose a place'}
          </Button>
        )}
      </div>
      {changing ? (
        <KeyForm
          label="Key of a board or a ticket"
          submitLabel="Save"
          refusal={refusal}
          onSubmit={save}
          onDraftChange={() => setRefusal(null)}
        />
      ) : null}
    </div>
  );
}

import { useState } from 'react';
import { boardIdsOf } from '@/domain/managerBoards';
import type { Manager } from '@/domain/managers';
import { KeyForm } from '@/features/item-keys/KeyForm';
import { RecordLink } from '@/features/linked-text/LinkedText';
import { Part } from '@/features/page-part/Part';
import { useBoardsStore } from '@/store/boards';
import { useManagersStore } from '@/store/managers';
import { Button } from '@/ui';

export function ManagerBoards({ manager }: { manager: Manager }) {
  const { boards } = useBoardsStore();
  const { leadBoard, leaveBoard } = useManagersStore();
  const [refusal, setRefusal] = useState<string | null>(null);
  if (manager.projectId === null) return null;
  const add = (key: string) => {
    const refused = leadBoard(manager.id, key);
    setRefusal(refused);
    return refused === null;
  };
  return (
    <Part title="Boards" note="The manager works on these boards, and on the tickets of its designs. A board has one manager at most.">
      <ul className="space-y-1.5">
        {boards
          .filter(({ id }) => boardIdsOf(manager).includes(id))
          .map(({ id, key, name }) => (
            <li key={id} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-style-body">
              <RecordLink to={{ page: 'boards', boardId: id }}>
                {key} {name}
              </RecordLink>
              <Button size="sm" variant="ghost" aria-label={`Stop leading ${key}`} onClick={() => leaveBoard(manager.id, id)}>
                Remove
              </Button>
            </li>
          ))}
      </ul>
      <KeyForm label="Key of a board" submitLabel="Add" refusal={refusal} onSubmit={add} onDraftChange={() => setRefusal(null)} />
    </Part>
  );
}

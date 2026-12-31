import { managerOfBoard } from '@/domain/managerBoards';
import { useManagersStore } from '@/store/managers';
import { Portrait } from '@/ui';

export function BoardEmoji({ boardId }: { boardId: string }) {
  const { managers } = useManagersStore();
  const manager = managerOfBoard(managers, boardId);
  if (!manager) return null;
  return (
    <span title={`Manager: ${manager.name}`}>
      <Portrait emoji={manager.emoji} small />
    </span>
  );
}

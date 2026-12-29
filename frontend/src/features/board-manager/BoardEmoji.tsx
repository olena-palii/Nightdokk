import { useManagersStore } from '@/store/managers';
import { Portrait } from '@/ui';

export function BoardEmoji({ boardId }: { boardId: string }) {
  const manager = useManagersStore().managers.find((item) => item.boardId === boardId);
  if (!manager) return null;
  return (
    <span title={`Manager: ${manager.name}`}>
      <Portrait emoji={manager.emoji} small />
    </span>
  );
}

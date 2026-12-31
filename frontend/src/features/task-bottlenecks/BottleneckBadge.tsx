import { runIdsOf } from '@/domain/tasks';
import { useTicketBook } from '@/features/ticket-book/useTicketBook';

import { Badge } from '@/ui';
import { useBoardsStore } from '@/store/boards';

export function BottleneckBadge({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <Badge tone="quiet">
      Blocks {count} {count === 1 ? 'task' : 'tasks'}
    </Badge>
  );
}

export function RunBottleneckBadge({ runId }: { runId: string }) {
  const { tickets } = useBoardsStore();
  const { blocksCount } = useTicketBook();
  const linked = tickets.find((task) => runIdsOf(task).includes(runId));
  return linked ? <BottleneckBadge count={blocksCount(linked)} /> : null;
}

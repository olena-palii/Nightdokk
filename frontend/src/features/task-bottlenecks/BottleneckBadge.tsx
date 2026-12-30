import { runIdsOf } from '@/domain/tasks';
import { blockedTaskCount } from '@/domain/dependencies';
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
  const { isDone, blocksNobody } = useTicketBook();
  const linked = tickets.find((task) => runIdsOf(task).includes(runId));
  if (!linked) return null;
  if (blocksNobody(linked)) return null;
  const count = blockedTaskCount(linked.id, tickets, isDone);
  return <BottleneckBadge count={count} />;
}

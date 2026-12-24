import { blockedTaskCount } from '@/domain/dependencies';
import { taskColumn } from '@/domain/tasks';

import { Badge } from '@/ui';
import { useBoardsStore } from '@/store/boards';
import { useRunsStore } from '@/store/runs';

export function BottleneckBadge({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <Badge tone="quiet">
      Blocks {count} {count === 1 ? 'task' : 'tasks'}
    </Badge>
  );
}

export function RunBottleneckBadge({ runId }: { runId: string }) {
  const { tasks } = useBoardsStore();
  const { runs } = useRunsStore();
  const linked = tasks.find((task) => task.work.kind === 'agent' && task.work.runId === runId);
  if (!linked) return null;
  const runsById = new Map(runs.map((run) => [run.id, run]));
  if (taskColumn(linked, runsById) === 'done') return null;
  const count = blockedTaskCount(linked.id, tasks, (other) => taskColumn(other, runsById) === 'done');
  return <BottleneckBadge count={count} />;
}

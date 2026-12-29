import { useDesignsOfTask } from '@/features/design-parts/DesignLinks';
import { needsAttention } from '@/domain/format';
import { planNeedsYou, taskColumn, taskRun } from '@/domain/tasks';
import { byPriority } from '@/domain/priority';
import { blockedTaskCount, openDependencies } from '@/domain/dependencies';
import type { BoardColumn, BoardTask } from '@/domain/types';
import type { RunFileTarget } from '@/features/task-card/TaskCard';
import { useTaskDrag } from '@/features/board-columns/useTaskDrag';
import { useBoardsStore } from '@/store/boards';
import { useRunsStore } from '@/store/runs';
import { useIssuesStore } from '@/store/issues';

export function useBoardCards({
  taskId,
  onOpenRun,
  onOpenPlan,
  onOpenDetails,
}: {
  taskId: string | undefined;
  onOpenRun: (runId: string, target?: RunFileTarget) => void;
  onOpenPlan: (taskId: string) => void;
  onOpenDetails: (taskId: string) => void;
}) {
  const { tasks, moveTask, delegateTask, startPlanning, setTaskPriority } = useBoardsStore();
  const { runs } = useRunsStore();
  const { issues } = useIssuesStore();
  const runsById = new Map(runs.map((run) => [run.id, run]));
  const columnOf = (task: BoardTask) => taskColumn(task, runsById);
  const { cardDragProps, columnDropProps } = useTaskDrag({ tasks, columnOf, onMove: moveTask });
  const tasksById = new Map(tasks.map((task) => [task.id, task]));

  const openPlan = (task: BoardTask) => {
    if (task.work.kind !== 'planning') return;
    if (task.work.plan.state === 'not_started') startPlanning(task.id);
    onOpenPlan(task.id);
  };

  const designsOf = useDesignsOfTask();
  const getCardProps = (task: BoardTask) => ({
    task,
    column: columnOf(task),
    run: taskRun(task, runsById),
    waitsFor: openDependencies(task, tasksById, (other) => columnOf(other) === 'done').map(({ key }) => key),
    blocksCount: columnOf(task) === 'done' ? 0 : blockedTaskCount(task.id, tasks, (other) => columnOf(other) === 'done'),
    fixes: issues.filter((issue) => issue.taskIds.includes(task.id)).map(({ key }) => key),
    designs: designsOf(task.key),
    targeted: task.id === taskId,
    ...cardDragProps(task),
    onDelegate: () => delegateTask(task.id),
    onOpenPlan: () => openPlan(task),
    onOpenRun,
    onOpenDetails: () => onOpenDetails(task.id),
    onPriorityChange: (priority: BoardTask['priority']) => setTaskPriority(task.id, priority),
  });

  const needsYou = (task: BoardTask) => {
    if (task.work.kind === 'planning') return planNeedsYou(task.work.plan);
    const run = taskRun(task, runsById);
    return run !== null && needsAttention(run);
  };

  const tasksInColumn = (items: readonly BoardTask[], column: BoardColumn) => {
    const columnTasks = items.filter((task) => columnOf(task) === column);
    return byPriority(columnTasks).sort((a, b) => Number(needsYou(b)) - Number(needsYou(a)));
  };

  return { columnOf, columnDropProps, getCardProps, needsYou, tasksInColumn };
}

import { useDesignsOfTask } from '@/features/design-parts/DesignLinks';
import { needsAttention } from '@/domain/format';
import { boardColumn, moveRefusal, taskRun } from '@/domain/tasks';
import { byPriority } from '@/domain/priority';
import { blockedTaskCount, openDependencies } from '@/domain/dependencies';
import type { BoardColumn, BoardTask, TaskAssignee } from '@/domain/types';
import type { RunFileTarget } from '@/features/task-card/TaskCard';
import { useTaskDrag } from '@/features/board-columns/useTaskDrag';
import { useBoardsStore } from '@/store/boards';
import { useRunsStore } from '@/store/runs';
import { useIssuesStore } from '@/store/issues';
import { useLibraryStore } from '@/store/library';
import { useSaveNotice } from '@/ui';

const COLUMNS: readonly BoardColumn[] = ['backlog', 'ready', 'doing', 'review', 'done'];

export function useBoardCards({
  taskId,
  onOpenRun,
  onOpenDetails,
}: {
  taskId: string | undefined;
  onOpenRun: (runId: string, target?: RunFileTarget) => void;
  onOpenDetails: (taskId: string) => void;
}) {
  const { tasks, moveTask, assignTask, setTaskPriority } = useBoardsStore();
  const { runs } = useRunsStore();
  const { issues } = useIssuesStore();
  const { areasOf } = useLibraryStore();
  const runsById = new Map(runs.map((run) => [run.id, run]));
  const tasksById = new Map(tasks.map((task) => [task.id, task]));
  const columnOf = (task: BoardTask) => boardColumn(task, tasksById, runsById);
  const refusalOf = (task: BoardTask, column: BoardColumn) => moveRefusal(task, column, tasksById, runsById);
  const canMove = (task: BoardTask, column: BoardColumn) => columnOf(task) !== column && refusalOf(task, column) === null;
  const showNotice = useSaveNotice();
  const dropTask = (task: BoardTask, column: BoardColumn) => {
    const refusal = refusalOf(task, column);
    if (refusal) showNotice({ key: 'move', message: refusal, refused: true });
    else moveTask(task.id, column);
  };
  const { cardDragProps, columnDropProps } = useTaskDrag({ tasks, canMove, onDrop: dropTask });

  const areasOfTask = (task: BoardTask) => {
    const run = taskRun(task, runsById);
    return (run && areasOf(run)) ?? [];
  };

  const designsOf = useDesignsOfTask();
  const getCardProps = (task: BoardTask) => ({
    task,
    column: columnOf(task),
    run: taskRun(task, runsById),
    areas: areasOfTask(task),
    waitsFor: openDependencies(task, tasksById, (other) => columnOf(other) === 'done').map(({ key }) => key),
    blocksCount: columnOf(task) === 'done' ? 0 : blockedTaskCount(task.id, tasks, (other) => columnOf(other) === 'done'),
    fixes: issues.filter((issue) => issue.taskIds.includes(task.id)).map(({ key }) => key),
    designs: designsOf(task.key),
    targeted: task.id === taskId,
    ...cardDragProps(task),
    onAssign: (assignee: TaskAssignee) => assignTask(task.id, assignee),
    onOpenRun,
    onOpenDetails: () => onOpenDetails(task.id),
    moveTargets: task.work.kind === 'human' ? COLUMNS.filter((column) => canMove(task, column)) : [],
    onMove: (column: BoardColumn) => moveTask(task.id, column),
    onPriorityChange: (priority: BoardTask['priority']) => setTaskPriority(task.id, priority),
  });

  const needsYou = (task: BoardTask) => {
    const run = taskRun(task, runsById);
    return run !== null && needsAttention(run);
  };

  const tasksInColumn = (items: readonly BoardTask[], column: BoardColumn) => {
    const columnTasks = items.filter((task) => columnOf(task) === column);
    return byPriority(columnTasks.sort((a, b) => Number(needsYou(b)) - Number(needsYou(a))));
  };

  return { columnOf, columnDropProps, getCardProps, tasksInColumn };
}

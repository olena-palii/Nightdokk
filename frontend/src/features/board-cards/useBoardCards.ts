import { useDesignsOfTask } from '@/features/design-parts/DesignLinks';
import { needsAttention } from '@/domain/format';
import { statusNote } from '@/domain/statusReason';
import { taskRun } from '@/domain/tasks';
import { byPriority } from '@/domain/priority';
import { blockedTaskCount } from '@/domain/dependencies';
import type { BoardColumn, BoardTask, TaskAssignee } from '@/domain/types';
import type { RunFileTarget } from '@/features/task-card/TaskCard';
import { useTicketBook } from '@/features/ticket-book/useTicketBook';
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
  const { tickets, moveTask, closeAsWontDo, assignTask, setTaskPriority } = useBoardsStore();
  const { runs } = useRunsStore();
  const { issues } = useIssuesStore();
  const { areasOf } = useLibraryStore();
  const runsById = new Map(runs.map((run) => [run.id, run]));
  const book = useTicketBook();
  const { columnOf, isDone, partsOf, blockersOf, blocksNobody, moveRefusal, wontDoRefusal } = book;
  const canMove = (task: BoardTask, column: BoardColumn) => columnOf(task) !== column && moveRefusal(task, column) === null;
  const showNotice = useSaveNotice();
  const dropTask = (task: BoardTask, column: BoardColumn) => {
    const refusal = moveRefusal(task, column);
    if (refusal) showNotice({ key: 'move', message: refusal, refused: true });
    else moveTask(task.id, column);
  };
  const { cardDragProps, columnDropProps } = useTaskDrag({ tasks: tickets, canMove, onDrop: dropTask });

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
    hasParts: partsOf(task).length > 0,
    waitsFor: isDone(task) ? [] : blockersOf(task).map(({ key }) => key),
    note: statusNote(task, taskRun(task, runsById), book),
    blocksCount: blocksNobody(task) ? 0 : blockedTaskCount(task.id, tickets, isDone),
    fixes: issues.filter((issue) => issue.taskIds.includes(task.id)).map(({ key }) => key),
    designs: designsOf(task.key),
    targeted: task.id === taskId,
    ...cardDragProps(task),
    onAssign: (assignee: TaskAssignee) => assignTask(task.id, assignee),
    onOpenRun,
    onOpenDetails: () => onOpenDetails(task.id),
    moveTargets: task.work.kind === 'human' ? COLUMNS.filter((column) => canMove(task, column)) : [],
    onMove: (column: BoardColumn) => moveTask(task.id, column),
    onWontDo: wontDoRefusal(task) === null ? () => closeAsWontDo(task.id) : undefined,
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

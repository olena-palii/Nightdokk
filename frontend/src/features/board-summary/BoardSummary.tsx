import { BoardEmoji } from '@/features/board-manager/BoardEmoji';
import { PastManagers } from '@/features/board-manager/PastManagers';
import type { Board, BoardColumn, BoardTask } from '@/domain/types';
import { buildProgressSegments } from '@/features/board-columns/columns';
import { ItemKey } from '@/features/item-keys/ItemKey';
import { ProjectLabel } from '@/features/projects/ProjectLabel';
import { Badge, Button, Input, Panel, SegmentedMeter } from '@/ui';

export function BoardSummary({
  board,
  tasks,
  columnOf,
  taskQuery,
  onTaskQueryChange,
  showCollapseAll,
  allCollapsed,
  onToggleAll,
  onRestore,
}: {
  board: Board;
  tasks: readonly BoardTask[];
  columnOf: (task: BoardTask) => BoardColumn;
  taskQuery: string;
  onTaskQueryChange: (query: string) => void;
  showCollapseAll: boolean;
  allCollapsed: boolean;
  onToggleAll: () => void;
  onRestore: () => void;
}) {
  const totalTasks = tasks.length;
  const doneTasks = tasks.filter((task) => columnOf(task) === 'done').length;
  const progressPct = totalTasks === 0 ? 0 : Math.round((doneTasks / totalTasks) * 100);

  return (
    <Panel padding="md" className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-3">
          <BoardEmoji boardId={board.id} />
          <h2 className="text-style-heading">{board.name}</h2>
          <ItemKey value={board.key} />
          <ProjectLabel projectId={board.projectId} />
          {board.archived ? <Badge tone="quiet">Archived</Badge> : null}
          <span className="text-style-caption tabular-nums">
            {doneTasks} / {totalTasks} done
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5">
            <Input
              aria-label="Filter board tasks"
              placeholder="Filter by key or title…"
              value={taskQuery}
              onChange={(event) => onTaskQueryChange(event.target.value)}
              className="w-44 py-1 text-style-caption"
            />
            {taskQuery ? (
              <Button size="sm" variant="ghost" onClick={() => onTaskQueryChange('')}>
                Clear
              </Button>
            ) : null}
          </div>
          {showCollapseAll ? (
            <Button size="sm" variant="secondary" onClick={onToggleAll}>
              {allCollapsed ? 'Expand all' : 'Collapse all'}
            </Button>
          ) : null}
          {board.archived ? (
            <Button size="sm" variant="secondary" onClick={() => onRestore()}>
              Restore board
            </Button>
          ) : null}
        </div>
      </div>
      <SegmentedMeter
        segments={buildProgressSegments(tasks, columnOf)}
        total={totalTasks}
        valueNow={progressPct}
        label={`${board.name} progress`}
      />
      <PastManagers boardId={board.id} />
    </Panel>
  );
}

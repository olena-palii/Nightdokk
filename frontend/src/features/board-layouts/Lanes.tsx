import type { ReactNode } from 'react';
import { boardColumns, type BoardTask } from '@/domain/types';
import { COLUMN_LABELS, ColumnName, buildProgressSegments } from '@/features/board-columns/columns';
import type { DropLane } from '@/features/board-columns/useTaskDrag';
import { Badge, Button, Panel, SegmentedMeter, cx } from '@/ui';
import type { BoardLayoutProps, LanesProps } from './layout';

export interface Lane extends DropLane {
  kind: string;
  title: string;
  heading: ReactNode;
  storyTitleOf?: (task: BoardTask) => string | undefined;
}

function ColumnHeader({ visibleTasks, columnOf }: Pick<BoardLayoutProps, 'visibleTasks' | 'columnOf'>) {
  return (
    <div className="stick-below-head z-(--layer-sticky) hidden min-h-10 border-b border-divider bg-surface-muted @min-[56rem]:grid @min-[56rem]:grid-cols-5">
      {boardColumns.map((column) => {
        const count = visibleTasks.filter((task) => columnOf(task) === column).length;
        return (
          <div key={column} className="flex items-center justify-between border-r border-border px-3 py-1.5 last:border-r-0">
            <ColumnName column={column} />
            <span className="text-style-caption tabular-nums">{count}</span>
          </div>
        );
      })}
    </div>
  );
}

function CollapseButton({ title, collapsed, onToggle }: { title: string; collapsed: boolean; onToggle: () => void }) {
  return (
    <Button
      size="sm"
      variant="ghost"
      aria-expanded={!collapsed}
      aria-label={`${collapsed ? 'Expand' : 'Collapse'} ${title}`}
      onClick={onToggle}
      className="shrink-0 px-1.5">
      <svg
        aria-hidden="true"
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={`h-3.5 w-3.5 transition-transform ${collapsed ? '-rotate-90' : 'rotate-0'}`}>
        <path d="M4 6l4 4 4-4" />
      </svg>
    </Button>
  );
}

function LaneProgress({ title, tasks, columnOf }: { title: string; tasks: readonly BoardTask[]; columnOf: BoardLayoutProps['columnOf'] }) {
  const done = tasks.filter((task) => columnOf(task) === 'done').length;
  const percent = tasks.length === 0 ? 0 : Math.round((done / tasks.length) * 100);
  return (
    <div className="ml-auto flex shrink-0 items-center gap-2.5">
      <div className="w-20 @min-[40rem]:w-32 xl:w-40">
        <SegmentedMeter
          segments={buildProgressSegments(tasks, columnOf)}
          total={tasks.length}
          valueNow={percent}
          label={`${title} progress`}
        />
      </div>
      <span className="min-w-10 text-right text-style-caption tabular-nums">
        {done}/{tasks.length}
      </span>
    </div>
  );
}

function LaneColumns({
  lane,
  visibleLaneTasks,
  tasksInColumn,
  columnDropProps,
  renderCard,
}: {
  lane: Lane;
  visibleLaneTasks: readonly BoardTask[];
} & Pick<BoardLayoutProps, 'tasksInColumn' | 'columnDropProps' | 'renderCard'>) {
  return (
    <div className="grid grid-cols-1 divide-y divide-divider @min-[56rem]:grid-cols-5 @min-[56rem]:divide-x @min-[56rem]:divide-y-0">
      {boardColumns.map((column) => {
        const columnTasks = tasksInColumn(visibleLaneTasks, column);
        const { isDropTarget, attributes } = columnDropProps(column, lane);

        return (
          <div
            key={column}
            role="region"
            aria-label={`${lane.title} ${COLUMN_LABELS[column]}`}
            {...attributes}
            className={cx(
              'flex min-h-10 @min-[56rem]:min-h-24 flex-col gap-2 bg-surface/60 p-1.5 xl:p-2.5 transition-colors',
              isDropTarget && 'bg-highlight/50 ring-1 ring-inset ring-highlight-border',
            )}>
            <div className="flex items-center justify-between @min-[56rem]:hidden">
              <span className="text-style-overline">{COLUMN_LABELS[column]}</span>
              <span className="text-style-caption">{columnTasks.length}</span>
            </div>
            {columnTasks.map((task) => renderCard(task, lane.storyTitleOf?.(task)))}
          </div>
        );
      })}
    </div>
  );
}

function LaneRow({ lane, ...props }: LanesProps & { lane: Lane }) {
  const { tasks, visibleTasks, filtering, collapsedLanes, onToggleLane, needsYou, columnOf } = props;
  const laneTasks = tasks.filter(lane.holds);
  const visibleLaneTasks = visibleTasks.filter(lane.holds);
  if (filtering && !visibleLaneTasks.length) return null;
  const waiting = visibleLaneTasks.filter(needsYou).length;
  const collapsed = Boolean(collapsedLanes[lane.id]);

  return (
    <section aria-label={`${lane.kind}: ${lane.title}`}>
      <div className="relative z-(--layer-page) flex min-h-10 flex-wrap items-center gap-x-2.5 gap-y-1 border-b border-divider bg-surface-muted px-3 py-1">
        <CollapseButton title={lane.title} collapsed={collapsed} onToggle={() => onToggleLane(lane.id)} />
        {lane.heading}
        {waiting > 0 && <Badge tone="quiet">{waiting} for you</Badge>}
        <LaneProgress title={lane.title} tasks={laneTasks} columnOf={columnOf} />
      </div>

      {!collapsed ? <LaneColumns lane={lane} visibleLaneTasks={visibleLaneTasks} {...props} /> : null}
    </section>
  );
}

export function Lanes({ lanes, ...props }: LanesProps & { lanes: readonly Lane[] }) {
  return (
    <Panel className="overflow-x-clip" padding="none">
      <ColumnHeader visibleTasks={props.visibleTasks} columnOf={props.columnOf} />

      <div className="divide-y divide-divider">
        {lanes.map((lane) => (
          <LaneRow key={lane.id} lane={lane} {...props} />
        ))}
      </div>
    </Panel>
  );
}

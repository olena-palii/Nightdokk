import { FileText } from 'lucide-react';
import { useEffect, useRef, type PointerEvent } from 'react';
import { runStatus } from '@/domain/format';
import type { ProjectArea } from '@/domain/projectAreas';
import { AreaLabels } from '@/features/area-labels/AreaLabels';
import type { BoardColumn, BoardTask, Run, TaskAssignee, TaskPlan } from '@/domain/types';
import { isStartColumn, openChecks } from '@/domain/tasks';
import { AssigneePicker, type AssigneePickerProps } from '@/features/task-assignee/AssigneePicker';
import { Badge, HumanLabel, RobotBubble, cx, focusRing, type StatusTone, Panel } from '@/ui';
import { ToCheckBadge } from '@/features/task-comments/ToCheckBadge';
import { TypeIcon } from '@/features/task-type/TypeIcon';
import { StoryName } from '@/features/task-type/StoryName';
import { DesignLink, type TaskDesign } from '@/features/design-parts/DesignLinks';
import { ItemKey, KeyList } from '@/features/item-keys/ItemKey';
import { BottleneckBadge } from '@/features/task-bottlenecks/BottleneckBadge';
import { PriorityPicker, type PriorityPickerProps } from '@/features/task-priority/PriorityPicker';

const PLAN_BUBBLES: Record<TaskPlan['state'], { label: string; tone: StatusTone }> = {
  thinking: { label: 'Planning', tone: 'quiet' },
  question: { label: 'Answer question', tone: 'attention' },
  awaiting_approval: { label: 'Approve plan', tone: 'attention' },
};

export interface TaskCardProps {
  task: BoardTask;
  column: BoardColumn;
  run: Run | null;
  storyTitle?: string;
  waitsFor: readonly string[];
  blocksCount: number;
  areas: readonly ProjectArea[];
  fixes: readonly string[];
  designs: readonly TaskDesign[];
  targeted?: boolean;
  isDragging: boolean;
  onDragPress: (event: PointerEvent<HTMLDivElement>) => void;
  onAssign: AssigneePickerProps['onChange'];
  onStart: () => void;
  onOpenRun: (runId: string, target?: RunFileTarget) => void;
  onOpenDetails: () => void;
  onPriorityChange: PriorityPickerProps['onChange'];
}

type OwnerProps = Pick<TaskCardProps, 'task' | 'run' | 'column' | 'onAssign' | 'onOpenRun' | 'onStart'>;

function openAssignee({ work }: BoardTask, column: BoardColumn): TaskAssignee | null {
  if (work.kind === 'to_start') return 'agent';
  return work.kind === 'human' && isStartColumn(column) ? 'you' : null;
}

function bubbleOf(run: Run, column: BoardColumn): { label: string; tone: StatusTone } {
  if (run.planning && run.status.state !== 'paused_user') return PLAN_BUBBLES[run.planning.state];
  const { label, tone } = runStatus(run);
  return { label, tone: column === 'done' ? 'quiet' : tone };
}

export function TaskAgent({ task, run, column, onOpenRun, onStart }: OwnerProps) {
  if (run) return <RobotBubble {...bubbleOf(run, column)} onClick={() => onOpenRun(run.id)} />;
  if (task.work.kind !== 'to_start' || column !== 'ready') return null;
  return <RobotBubble label="Let's start?" tone="attention" onClick={onStart} />;
}

export function TaskAssigneeField({ task, column, onAssign }: OwnerProps) {
  const assignee = openAssignee(task, column);
  if (assignee) return <AssigneePicker assignee={assignee} taskTitle={task.title} onChange={onAssign} />;
  return task.work.kind === 'human' ? <HumanLabel /> : null;
}

export function TaskOwner(props: OwnerProps) {
  return (
    <>
      <TaskAssigneeField {...props} />
      <TaskAgent {...props} />
    </>
  );
}

export type RunFileTarget = 'plan' | 'report';

function cardFile(run: Run, column: BoardColumn): { name: string; target: RunFileTarget } | null {
  const report = run.artifacts.find((file) => file.kind === 'report');
  if (report && (column === 'review' || column === 'done')) return { name: report.name, target: 'report' };
  const plan = run.artifacts.find((file) => file.kind === 'plan');
  return plan ? { name: plan.name, target: 'plan' } : null;
}

function RunFileButton({ run, column, onOpenRun }: { run: Run | null; column: BoardColumn; onOpenRun: TaskCardProps['onOpenRun'] }) {
  const file = run ? cardFile(run, column) : null;
  if (!run || !file) return null;
  return (
    <button
      type="button"
      className="ml-auto inline-flex max-w-full cursor-pointer items-center gap-1 border rounded-control border-border bg-surface-elevated px-1.5 py-1 xl:gap-1.5 xl:px-2 text-style-caption text-text-secondary hover:border-highlight-border hover:text-heading"
      onClick={() => onOpenRun(run.id, file.target)}>
      <FileText size={15} aria-hidden />
      <span className="min-w-0 wrap-anywhere">{file.name}</span>
    </button>
  );
}

type TaskLabelsProps = Pick<TaskCardProps, 'task' | 'areas' | 'blocksCount' | 'waitsFor' | 'column'>;

export function TaskLabels({ task, areas, blocksCount, waitsFor, column }: TaskLabelsProps) {
  const toCheck = openChecks(task).length;
  const blocked = waitsFor.length > 0 && column !== 'done';
  if (areas.length === 0 && blocksCount <= 0 && toCheck === 0 && !blocked) return null;
  return (
    <div className="flex flex-wrap items-center gap-1">
      <AreaLabels areas={areas} />
      {blocked ? <Badge tone="danger">Blocked</Badge> : null}
      <ToCheckBadge ticket={task} />
      <BottleneckBadge count={blocksCount} />
    </div>
  );
}

function useFocusWhenTargeted(targeted: boolean | undefined) {
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (targeted) card.current?.focus();
  }, [targeted]);
  return card;
}

export function TaskCard({
  task,
  column,
  run,
  storyTitle,
  waitsFor,
  blocksCount,
  areas,
  fixes,
  designs,
  targeted,
  isDragging,
  onDragPress,
  onAssign,
  onStart,
  onOpenRun,
  onOpenDetails,
  onPriorityChange,
}: TaskCardProps) {
  const card = useFocusWhenTargeted(targeted);
  const canDrag = task.work.kind === 'human';

  return (
    <Panel
      ref={card}
      role="group"
      aria-label={task.title}
      tabIndex={targeted ? -1 : undefined}
      data-column={column}
      onPointerDown={canDrag ? onDragPress : undefined}
      className={cx(
        'flex flex-col overflow-hidden transition-colors hover:border-highlight-border',
        targeted && 'focus:focus-outline',
        canDrag && 'cursor-grab select-none active:cursor-grabbing',
        isDragging && 'opacity-50',
      )}>
      <div className="flex flex-1 flex-col gap-1.5 px-2 xl:px-3 py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-1.5 pointer-coarse:mb-1">
          <span className="flex items-center gap-1.5">
            <TypeIcon type={task.type} />
            <ItemKey value={task.key} />
          </span>
          <PriorityPicker priority={task.priority} taskTitle={task.title} onChange={onPriorityChange} />
        </div>
        <button
          type="button"
          onClick={onOpenDetails}
          className={cx(
            'cursor-pointer text-left text-style-body wrap-anywhere leading-snug font-medium text-heading hover:underline',
            focusRing,
          )}>
          {task.title}
        </button>
        <StoryName title={storyTitle} />
        <TaskLabels {...{ task, areas, blocksCount, waitsFor, column }} />
        <KeyList label="waits for" keys={waitsFor} />
        <KeyList label="fixes" keys={fixes} />
      </div>

      <div className="flex min-h-11 flex-wrap items-center justify-between gap-2 border-t border-divider bg-surface-subtle px-2 xl:px-3 py-2">
        <TaskOwner {...{ task, run, column, onAssign, onOpenRun, onStart }} />
        <div className="flex min-w-0 flex-auto flex-wrap items-center gap-2 empty:hidden">
          {designs.map(({ design, place }) => (
            <DesignLink key={design.id} design={design} place={place} />
          ))}
          <RunFileButton run={run} column={column} onOpenRun={onOpenRun} />
        </div>
      </div>
    </Panel>
  );
}

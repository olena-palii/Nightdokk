import { FileText } from 'lucide-react';
import { useEffect, useRef, type PointerEvent } from 'react';
import { needsAttention, runStatus } from '@/domain/format';
import { OWNER_MOVE_LABELS } from '@/domain/ownerMove';
import type { ProjectArea } from '@/domain/projectAreas';
import { AreaLabels } from '@/features/area-labels/AreaLabels';
import type { BoardColumn, BoardTask, Run, TaskAssignee, Ticket } from '@/domain/types';
import type { StatusNote } from '@/domain/statusReason';
import { isStartColumn, openChecks } from '@/domain/tasks';
import { AssigneePicker, type AssigneePickerProps } from '@/features/task-assignee/AssigneePicker';
import { Badge, HumanLabel, RobotBubble, cx, focusRing, Panel } from '@/ui';
import { ToCheckBadge } from '@/features/task-comments/ToCheckBadge';
import { TypeIcon } from '@/features/task-type/TypeIcon';
import { PartsProgress } from '@/features/ticket-type/PartsProgress';
import { ParentName } from '@/features/task-type/ParentName';
import { DesignLink, type TaskDesign } from '@/features/design-parts/DesignLinks';
import { ItemKey, KeyList } from '@/features/item-keys/ItemKey';
import { BottleneckBadge } from '@/features/task-bottlenecks/BottleneckBadge';
import { PriorityPicker, type PriorityPickerProps } from '@/features/task-priority/PriorityPicker';

export interface TaskCardProps {
  task: BoardTask;
  column: BoardColumn;
  run: Run | null;
  parent?: Ticket;
  hasParts?: boolean;
  waitsFor: readonly string[];
  note?: StatusNote | null;
  blocksCount: number;
  areas: readonly ProjectArea[];
  fixes: readonly string[];
  designs: readonly TaskDesign[];
  targeted?: boolean;
  isDragging: boolean;
  onDragPress: (event: PointerEvent<HTMLDivElement>) => void;
  onAssign: AssigneePickerProps['onChange'];
  onOpenRun: (runId: string, target?: RunFileTarget) => void;
  onOpenDetails: () => void;
  onPriorityChange: PriorityPickerProps['onChange'];
}

type OwnerProps = Pick<TaskCardProps, 'task' | 'run' | 'column' | 'hasParts' | 'onAssign' | 'onOpenRun'>;

function openAssignee({ work }: BoardTask, column: BoardColumn): TaskAssignee | null {
  if (work.kind === 'to_start') return 'agent';
  return work.kind === 'human' && isStartColumn(column) ? 'you' : null;
}

function agentAsk(run: Run): string | null {
  if (!needsAttention(run)) return null;
  return run.status.state === 'waiting_input' ? OWNER_MOVE_LABELS[run.status.reason] : runStatus(run).label;
}

function TaskAgent({ run, onOpenRun }: Pick<OwnerProps, 'run' | 'onOpenRun'>) {
  if (!run) return null;
  return <RobotBubble ask={agentAsk(run)} onClick={() => onOpenRun(run.id)} />;
}

function TaskAssigneeField({ task, column, onAssign }: OwnerProps) {
  const assignee = openAssignee(task, column);
  if (assignee) return <AssigneePicker assignee={assignee} taskTitle={task.title} onChange={onAssign} />;
  return task.work.kind === 'human' ? <HumanLabel /> : null;
}

export function TaskOwner(props: OwnerProps) {
  if (props.hasParts) return <PartsProgress ticket={props.task} />;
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

const NOTE_TONES: Record<StatusNote, 'danger' | 'attention' | 'review' | 'quiet'> = {
  'Run failed': 'danger',
  'Cancelled by you': 'attention',
  'All parts done': 'review',
  "Won't do": 'quiet',
};

type TaskLabelsProps = Pick<TaskCardProps, 'task' | 'areas' | 'blocksCount' | 'waitsFor' | 'column' | 'note'>;

export function TaskLabels({ task, areas, blocksCount, waitsFor, column, note }: TaskLabelsProps) {
  const toCheck = openChecks(task).length;
  const blocked = waitsFor.length > 0 && column !== 'done';
  if (areas.length === 0 && blocksCount <= 0 && toCheck === 0 && !blocked && !note) return null;
  return (
    <div className="flex flex-wrap items-center gap-1">
      <AreaLabels areas={areas} />
      {note ? <Badge tone={NOTE_TONES[note]}>{note}</Badge> : null}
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
  parent,
  hasParts,
  waitsFor,
  note,
  blocksCount,
  areas,
  fixes,
  designs,
  targeted,
  isDragging,
  onDragPress,
  onAssign,
  onOpenRun,
  onOpenDetails,
  onPriorityChange,
}: TaskCardProps) {
  const card = useFocusWhenTargeted(targeted);
  const canDrag = task.work.kind === 'human' || hasParts;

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
        <ParentName parent={parent} />
        <TaskLabels {...{ task, areas, blocksCount, waitsFor, column, note }} />
        <KeyList label="waits for" keys={waitsFor} />
        <KeyList label="fixes" keys={fixes} />
      </div>

      <div className="flex min-h-11 flex-wrap items-center justify-between gap-2 border-t border-divider bg-surface-subtle px-2 xl:px-3 py-2">
        <TaskOwner {...{ task, run, column, hasParts, onAssign, onOpenRun }} />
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

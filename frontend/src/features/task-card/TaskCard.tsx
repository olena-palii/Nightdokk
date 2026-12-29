import { FileText } from 'lucide-react';
import { useEffect, useRef, type PointerEvent } from 'react';
import { runStatus } from '@/domain/format';
import type { BoardColumn, BoardTask, Run, TaskPlan } from '@/domain/types';
import { runAgent } from '@/domain/runAgents';
import { Button, HumanLabel, RobotBubble, cx, focusRing, type StatusTone, Panel } from '@/ui';
import { DesignLink, type TaskDesign } from '@/features/design-parts/DesignLinks';
import { ItemKey, KeyList } from '@/features/item-keys/ItemKey';
import { BottleneckBadge } from '@/features/task-bottlenecks/BottleneckBadge';
import { PriorityPicker, type PriorityPickerProps } from '@/features/task-priority/PriorityPicker';

const PLAN_BUBBLES: Record<TaskPlan['state'], { label: string; tone: StatusTone }> = {
  not_started: { label: "Let's start?", tone: 'attention' },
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
  fixes: readonly string[];
  designs: readonly TaskDesign[];
  targeted?: boolean;
  isDragging: boolean;
  onDragPress: (event: PointerEvent<HTMLDivElement>) => void;
  onDelegate: () => void;
  onOpenPlan: () => void;
  onOpenRun: (runId: string, target?: RunFileTarget) => void;
  onOpenDetails: () => void;
  onPriorityChange: PriorityPickerProps['onChange'];
}

function CardBubble({
  run,
  planBubble,
  column,
  onOpenRun,
  onOpenPlan,
}: {
  run: Run | null;
  planBubble: { label: string; tone: StatusTone } | null;
  column: BoardColumn;
  onOpenRun: TaskCardProps['onOpenRun'];
  onOpenPlan: () => void;
}) {
  if (run) {
    const runBubble = runStatus(run);
    return (
      <RobotBubble
        member={runAgent(run).name}
        label={runBubble.label}
        tone={column === 'done' ? 'quiet' : runBubble.tone}
        onClick={() => onOpenRun(run.id)}
      />
    );
  }
  if (planBubble) return <RobotBubble {...planBubble} onClick={onOpenPlan} />;
  return <HumanLabel />;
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

function DelegateButton({ task, column, onDelegate }: { task: BoardTask; column: BoardColumn; onDelegate: () => void }) {
  if (task.work.kind !== 'human' || column !== 'backlog') return null;
  return (
    <Button size="sm" variant="secondary" className="ml-auto" onClick={onDelegate}>
      Delegate
    </Button>
  );
}

function CardTags({ task, blocksCount, onPriorityChange }: Pick<TaskCardProps, 'task' | 'blocksCount' | 'onPriorityChange'>) {
  return (
    <div className="@container pointer-coarse:mb-1">
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
        <ItemKey value={task.key} />
        <div className="empty:hidden @max-[13rem]:order-last @max-[13rem]:basis-full">
          <BottleneckBadge count={blocksCount} />
        </div>
        <span className="ml-auto">
          <PriorityPicker priority={task.priority} taskTitle={task.title} onChange={onPriorityChange} />
        </span>
      </div>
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
  fixes,
  designs,
  targeted,
  isDragging,
  onDragPress,
  onDelegate,
  onOpenPlan,
  onOpenRun,
  onOpenDetails,
  onPriorityChange,
}: TaskCardProps) {
  const card = useFocusWhenTargeted(targeted);
  const canDrag = task.work.kind === 'human';

  const planBubble = task.work.kind === 'planning' ? PLAN_BUBBLES[task.work.plan.state] : null;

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
        {storyTitle ? <span className="line-clamp-2 text-style-caption wrap-anywhere text-text-faint">{storyTitle}</span> : null}
        <CardTags task={task} blocksCount={blocksCount} onPriorityChange={onPriorityChange} />
        <button
          type="button"
          onClick={onOpenDetails}
          className={cx(
            'cursor-pointer text-left text-style-body wrap-anywhere leading-snug font-medium text-heading hover:underline',
            focusRing,
          )}>
          {task.title}
        </button>
        <KeyList label="waits for" keys={waitsFor} />
        <KeyList label="fixes" keys={fixes} />
      </div>

      <div className="flex min-h-11 flex-wrap items-center justify-between gap-2 border-t border-divider bg-surface-subtle px-2 xl:px-3 py-2">
        <CardBubble run={run} planBubble={planBubble} column={column} onOpenRun={onOpenRun} onOpenPlan={onOpenPlan} />
        <div className="flex min-w-0 flex-auto flex-wrap items-center gap-2 empty:hidden">
          {designs.map(({ design, place }) => (
            <DesignLink key={design.id} design={design} place={place} />
          ))}
          <RunFileButton run={run} column={column} onOpenRun={onOpenRun} />
          <DelegateButton task={task} column={column} onDelegate={onDelegate} />
        </div>
      </div>
    </Panel>
  );
}

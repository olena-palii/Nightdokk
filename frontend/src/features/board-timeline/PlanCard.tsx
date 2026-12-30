import { Route } from 'lucide-react';
import type { CSSProperties } from 'react';
import { runStatus } from '@/domain/format';
import { COLUMN_LABELS, ColumnMark } from '@/features/board-columns/columns';
import { ItemKey } from '@/features/item-keys/ItemKey';
import { TypeIcon } from '@/features/task-type/TypeIcon';
import { Badge, Panel, cx, focusRing } from '@/ui';
import type { PlanItem } from './stepPlan';

function whoAndState({ task, run, column, waitsFor }: PlanItem): string {
  const who = task.work.kind === 'human' ? 'You' : 'Agent';
  if (waitsFor.length > 0) return `${who} · waits for ${waitsFor.join(', ')}`;
  return `${who} · ${run ? runStatus(run).label : COLUMN_LABELS[column]}`;
}

const LOOKS = {
  plain: 'hover:border-highlight-border',
  picked: '',
  'on-path': 'border-highlight-border',
  aside: 'opacity-45 hover:opacity-100 focus-within:opacity-100',
};

export interface PlanCardProps {
  item: PlanItem;
  style: CSSProperties;
  hasPath: boolean;
  look: 'plain' | 'picked' | 'on-path' | 'aside';
  onPick: (toggles: boolean) => void;
  onHover: (over: boolean) => void;
}

export function PlanCard({ item, style, hasPath, look, onPick, onHover }: PlanCardProps) {
  const { task, run, column, otherBoard } = item;
  return (
    <Panel
      as="li"
      data-plan-card={task.id}
      padding="sm"
      style={style}
      kind={look === 'picked' ? 'selected' : 'card'}
      onPointerEnter={(event) => onHover(event.pointerType !== 'touch')}
      onPointerLeave={() => onHover(false)}
      onClick={(event) => {
        const button = event.target instanceof Element ? event.target.closest('button') : null;
        onPick(button === null || button.hasAttribute('aria-pressed'));
      }}
      className={cx(
        'flex min-w-0 cursor-pointer flex-col gap-1.5 transition-opacity @min-[40rem]:[grid-area:var(--place)]',
        otherBoard && 'border-dashed bg-transparent',
        LOOKS[look],
      )}>
      <div className="flex items-center gap-1.5">
        <TypeIcon type={task.type} />
        <ItemKey value={task.key} />
        <span className="ml-auto flex items-center gap-1">
          {hasPath ? (
            <button
              type="button"
              aria-pressed={look === 'picked'}
              aria-label={`Path to ${task.key}`}
              title="Show the path to this task"
              className={cx(
                'touch-target relative inline-grid size-6 cursor-pointer place-items-center rounded-control text-text-secondary hover:bg-hover aria-pressed:text-accent-text',
                focusRing,
              )}>
              <Route size={14} aria-hidden />
            </button>
          ) : null}
          {task.priority ? <Badge tone={task.priority === 'P0' ? 'danger' : 'quiet'}>{task.priority}</Badge> : null}
        </span>
      </div>
      <button
        type="button"
        title={task.title}
        onClick={item.onOpenDetails}
        className={cx(
          'line-clamp-3 cursor-pointer text-left text-style-body wrap-anywhere hover:underline',
          otherBoard ? 'text-text-secondary' : 'font-medium text-heading',
          focusRing,
        )}>
        {task.title}
      </button>
      {otherBoard ? <p className="text-style-caption wrap-anywhere">Board {otherBoard}</p> : null}
      <div className="mt-auto flex items-start gap-1.5 text-style-caption">
        <span className="mt-1 inline-flex shrink-0">
          <ColumnMark column={column} />
        </span>
        {run ? (
          <button
            type="button"
            title="Open the run"
            onClick={() => item.onOpenRun(run.id)}
            className={cx('min-w-0 cursor-pointer text-left hover:underline', focusRing)}>
            {whoAndState(item)}
          </button>
        ) : (
          <span className="min-w-0">{whoAndState(item)}</span>
        )}
      </div>
    </Panel>
  );
}

import { PulsingDot } from './Badge';
import { StateMark } from './StateMark';
import type { StageBoxState } from './stageStates';
import { cx } from './cx';

export const STAGE_BOX_LABELS: Record<StageBoxState, string> = {
  not_started: 'not started',
  working: 'working',
  needs_you: 'needs you',
  review_ready: 'ready for review',
  waiting: 'resumes by itself',
  paused: 'paused by you',
  failed: 'failed',
  done: 'done',
  skipped: 'skipped',
  cancelled: 'cancelled',
};

export interface StageTrackItem {
  id: string;
  label: string;
  shortLabel: string;
  state: StageBoxState;
  problem?: { label: string; tone: 'danger' | 'attention' };
  attempt: number;
  returns?: number;
}

const STAGE_COLORS: Record<StageBoxState, string> = {
  not_started: 'border-border-strong bg-surface text-text-muted',
  working: 'border-info bg-info-soft text-info-text',
  needs_you: 'border-attention bg-attention-soft text-attention-text',
  review_ready: 'border-review bg-review-soft text-review-text',
  waiting: 'border-limit bg-limit-soft text-limit-text',
  paused: 'border-border-strong bg-surface-subtle text-text-secondary',
  failed: 'border-danger bg-danger-soft text-danger-text',
  done: 'border-success bg-success-soft text-success-text',
  skipped: 'stage-skipped border-dashed border-border-strong text-text-muted',
  cancelled: 'border-border-strong bg-surface-subtle text-text-secondary',
};

const ACTION_LABELS: Partial<Record<StageBoxState, string>> = {
  needs_you: 'font-semibold text-attention-text',
  review_ready: 'font-semibold text-review-text',
  failed: 'font-semibold text-danger-text',
};

export function StageIcon({ state, size }: { state: StageBoxState; size: number }) {
  return state === 'working' ? <PulsingDot /> : <StateMark state={state} size={size} />;
}

export function stageTone(item: StageTrackItem) {
  return item.problem?.tone === 'danger' ? 'failed' : item.state;
}

export function stageColors(item: StageTrackItem) {
  return STAGE_COLORS[stageTone(item)];
}

export function stageDescription(item: StageTrackItem): string {
  return `${item.label}: ${item.problem?.label ?? STAGE_BOX_LABELS[item.state]}`;
}

export function describeStage(item: StageTrackItem): string {
  const attempt = item.attempt > 1 ? `, attempt ${String(item.attempt)}` : '';
  const returns = item.returns ? `, sent the work back ${item.returns === 1 ? 'once' : `${String(item.returns)} times`}` : '';
  return `${stageDescription(item)}${attempt}${returns}`;
}

export function StageTrack({ items }: { items: readonly StageTrackItem[] }) {
  return (
    <div role="img" aria-label={`Stages. ${items.map(describeStage).join('; ')}`} className="flex w-full max-w-lg overflow-x-auto py-2">
      {items.map((item) => {
        const tone = stageTone(item);
        return (
          <span
            key={item.id}
            title={describeStage(item)}
            className="relative flex min-w-12 flex-1 flex-col items-center gap-1.5 after:absolute after:top-4 after:left-[calc(50%+1rem)] after:w-[calc(100%-2rem)] after:border-t after:border-border-strong last:after:hidden">
            <span className={cx('relative grid size-8 place-items-center border rounded-stage', stageColors(item))}>
              <StageIcon state={tone} size={12} />
              {item.attempt > 1 && (
                <span className="absolute -top-1.5 -right-1 z-(--layer-page) bg-surface-subtle px-1 rounded-badge text-micro leading-3.5 font-semibold tabular-nums text-text-secondary ring-1 ring-border-strong">
                  {item.attempt}
                </span>
              )}
            </span>
            <span className={cx('text-style-caption', ACTION_LABELS[tone])}>{item.shortLabel}</span>
          </span>
        );
      })}
    </div>
  );
}

import { cx } from './cx';

export type MeterTone = 'accent' | 'warn' | 'danger' | 'success';

export interface MeterProps {
  value: number;
  label: string;
  tone?: MeterTone;
  className?: string;
}

const FILL_CLASSES: Record<MeterTone, string> = {
  accent: 'bar-work',
  warn: 'bar-attention',
  danger: 'bar-danger',
  success: 'bar-success',
};

export function Meter({ value, label, tone = 'accent', className }: MeterProps) {
  const clamped = Math.max(0, Math.min(100, value));
  return (
    <div
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={clamped}
      className={cx('level w-full', className)}>
      <div className={cx('h-full motion-safe:transition-[width]', FILL_CLASSES[tone])} style={{ width: `${String(clamped)}%` }} />
    </div>
  );
}

export type SegmentTone =
  'progress-done' | 'progress-review' | 'progress-doing' | 'progress-ready' | 'success' | 'review' | 'accent' | 'info' | 'warn' | 'danger';

export interface MeterSegment {
  id: string;
  label: string;
  count: number;
  tone: SegmentTone;
}

export interface SegmentedMeterProps {
  segments: readonly MeterSegment[];
  total: number;
  label: string;
  valueNow: number;
  remainderLabel?: string;
  className?: string;
}

const SEGMENT_CLASSES: Record<SegmentTone, string> = {
  'progress-done': 'bar-success',
  'progress-review': 'bar-review',
  'progress-doing': 'bar-info',
  'progress-ready': 'bar-neutral',
  success: 'bar-success',
  review: 'bar-review',
  accent: 'bar-work',
  info: 'bar-info',
  warn: 'bar-attention',
  danger: 'bar-danger',
};

export function SegmentedMeter({ segments, total, label, valueNow, remainderLabel = 'Backlog', className }: SegmentedMeterProps) {
  const clamped = Math.max(0, Math.min(100, valueNow));
  const filledCount = segments.reduce((sum, segment) => sum + segment.count, 0);
  const remainderCount = Math.max(0, total - filledCount);
  const parts = segments
    .filter((segment) => segment.count > 0)
    .map(({ id, label, count, tone }) => ({ id, label, count, color: SEGMENT_CLASSES[tone] }));
  if (remainderCount > 0) {
    parts.push({ id: 'remainder', label: remainderLabel, count: remainderCount, color: 'bar-empty' });
  }
  const summary = parts.map((part) => `${part.label}: ${String(part.count)}`).join(' · ');

  return (
    <div className={cx('w-full', className)}>
      <div
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={clamped}
        aria-valuetext={summary ? `${String(clamped)}% · ${summary}` : 'No items'}
        title={summary || 'No items'}
        className={cx('flex h-(--token-meter-height) w-full overflow-hidden rounded-stack', total === 0 && 'bar-empty')}>
        {parts.map((part) => (
          <span
            key={part.id}
            data-segment={part.id}
            className={cx('border-surface-elevated first:border-0 border-l-(length:--token-chart-stack-gap)', part.color)}
            style={{ flex: part.count }}
          />
        ))}
      </div>
    </div>
  );
}

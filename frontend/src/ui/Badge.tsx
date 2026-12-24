import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import { cx, focusRing } from './cx';

export type StatusTone = 'attention' | 'review' | 'danger' | 'limit' | 'run' | 'done' | 'quiet';

export const BADGE_TONE_CLASSES: Record<StatusTone, string> = {
  attention: 'bg-attention-soft text-heading border-attention',
  review: 'bg-review-soft text-heading border-review',
  danger: 'bg-danger-soft text-heading border-danger',
  limit: 'bg-limit-soft text-heading border-limit',
  run: 'bg-info-soft text-heading border-info',
  done: 'bg-success-soft text-heading border-success',
  quiet: 'bg-surface-subtle text-text-secondary border-border',
};

const BADGE_MARKS: Record<StatusTone, string | null> = {
  attention: 'bg-attention',
  review: 'bg-review',
  danger: 'bg-danger',
  limit: 'bg-limit',
  run: 'bg-info',
  done: 'bg-success',
  quiet: null,
};

export const COUNT_TONE_CLASSES: Record<StatusTone, string> = {
  attention: 'bg-attention-soft text-heading',
  review: 'bg-review-soft text-heading',
  danger: 'bg-danger-soft text-heading',
  limit: 'bg-limit-soft text-heading',
  run: 'bg-info-soft text-heading',
  done: 'bg-success-soft text-heading',
  quiet: 'text-text-muted',
};

export interface BadgeProps {
  tone?: StatusTone;
  children: ReactNode;
  className?: string;
}

export function Badge({ tone = 'quiet', children, className }: BadgeProps) {
  return (
    <span
      data-tone={tone}
      className={cx(
        'inline-flex items-center gap-1.5 border px-1.5 py-0.5 text-xs leading-4 font-medium whitespace-nowrap',
        BADGE_TONE_CLASSES[tone],
        'border-transparent',
        className,
      )}>
      {BADGE_MARKS[tone] && <span aria-hidden className={cx('size-1.5 shrink-0', BADGE_MARKS[tone])} />}
      {children}
    </span>
  );
}

export interface CountBadgeProps {
  count: number;
  tone?: StatusTone;
  ariaHidden?: boolean;
  className?: string;
}

export function CountBadge({ count, tone = 'quiet', ariaHidden, className }: CountBadgeProps) {
  return (
    <span
      aria-hidden={ariaHidden}
      className={cx('px-1.5 py-0.25 text-style-caption font-medium tabular-nums', COUNT_TONE_CLASSES[tone], className)}>
      {count}
    </span>
  );
}

export function PulsingDot() {
  return <span aria-hidden="true" className="size-1.5 shrink-0 bg-current animate-breathe" />;
}

export interface ColorDotProps {
  color?: string | null;
  className?: string;
}

export function ColorDot({ color, className }: ColorDotProps) {
  return (
    <span
      aria-hidden="true"
      className={cx('inline-block h-2 w-2 shrink-0 bg-accent', className)}
      style={color ? { backgroundColor: color } : undefined}
    />
  );
}

export interface CodeTagProps {
  children: ReactNode;
  className?: string;
}

export function CodeTag({ children, className }: CodeTagProps) {
  return (
    <span
      className={cx(
        'inline-flex items-center border border-border bg-surface-muted px-1.5 py-0.5 text-style-code text-text-secondary',
        className,
      )}>
      {children}
    </span>
  );
}

interface TagListProps {
  tags: readonly string[];
  prefix?: ReactNode;
  renderTag?: (tag: string) => ReactNode;
  onRemove?: (tag: string) => void;
}

export function TagList({ tags, prefix, onRemove, renderTag }: TagListProps) {
  if (tags.length === 0) return null;
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      {prefix}
      {tags.map((tag) => (
        <CodeTag key={tag} className="max-w-full gap-1">
          <span className="min-w-0 truncate">{renderTag ? renderTag(tag) : tag}</span>
          {onRemove && (
            <button
              type="button"
              aria-label={`Remove tag ${tag}`}
              className={cx(
                '-my-0.5 -mr-1 grid size-6 shrink-0 cursor-pointer place-items-center hover:bg-danger-soft hover:text-danger-text',
                focusRing,
              )}
              onClick={() => onRemove(tag)}>
              <X size={14} aria-hidden />
            </button>
          )}
        </CodeTag>
      ))}
    </span>
  );
}

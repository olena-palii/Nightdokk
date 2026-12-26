import { X, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { cx, focusRing } from './cx';

export type StatusTone = 'attention' | 'review' | 'danger' | 'limit' | 'run' | 'done' | 'quiet';

export const BADGE_SURFACES: Record<StatusTone, string> = {
  attention: 'bg-attention-soft text-heading',
  review: 'bg-review-soft text-heading',
  danger: 'bg-danger-soft text-heading',
  limit: 'bg-limit-soft text-heading',
  run: 'bg-info-soft text-heading',
  done: 'bg-success-soft text-heading',
  quiet: 'bg-surface-subtle text-text-secondary',
};

export const BADGE_BORDERS: Record<StatusTone, string> = {
  attention: 'border-attention',
  review: 'border-review',
  danger: 'border-danger',
  limit: 'border-limit',
  run: 'border-info',
  done: 'border-success',
  quiet: 'border-border',
};

const BADGE_EDGES: Record<StatusTone, string> = {
  attention: 'border-attention/(--token-badge-edge)',
  review: 'border-review/(--token-badge-edge)',
  danger: 'border-danger/(--token-badge-edge)',
  limit: 'border-limit/(--token-badge-edge)',
  run: 'border-info/(--token-badge-edge)',
  done: 'border-success/(--token-badge-edge)',
  quiet: 'border-border/(--token-badge-edge)',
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

const COUNT_SURFACES: Record<StatusTone, string> = { ...BADGE_SURFACES, quiet: 'text-text-muted' };

export interface BadgeProps {
  tone?: StatusTone;
  icon?: LucideIcon;
  mark?: boolean;
  children: ReactNode;
  className?: string;
}

const BADGE_ICONS: Record<StatusTone, string> = {
  attention: 'text-attention',
  review: 'text-review',
  danger: 'text-danger',
  limit: 'text-limit',
  run: 'text-info',
  done: 'text-success',
  quiet: 'text-text-muted',
};

function BadgeMark({ tone, icon: Icon }: { tone: StatusTone; icon: LucideIcon | undefined }) {
  if (Icon) return <Icon size={12} strokeWidth={2.5} aria-hidden className={cx('shrink-0', BADGE_ICONS[tone])} />;
  return BADGE_MARKS[tone] && <span aria-hidden className={cx('size-1.5 shrink-0 rounded-dot', BADGE_MARKS[tone])} />;
}

export function Badge({ tone = 'quiet', icon, mark = true, children, className }: BadgeProps) {
  return (
    <span
      data-tone={tone}
      className={cx(
        'inline-flex items-center gap-1.5 border rounded-badge px-badge-x py-badge-y text-fine leading-4 font-medium whitespace-nowrap',
        BADGE_SURFACES[tone],
        BADGE_EDGES[tone],
        className,
      )}>
      {mark && <BadgeMark tone={tone} icon={icon} />}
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
      className={cx('rounded-badge px-badge-x py-0.25 text-style-caption font-medium tabular-nums', COUNT_SURFACES[tone], className)}>
      {count}
    </span>
  );
}

export function PulsingDot() {
  return <span aria-hidden="true" className="size-1.5 shrink-0 rounded-dot bg-current animate-breathe" />;
}

export interface ColorDotProps {
  color?: string | null;
  className?: string;
}

export function ColorDot({ color, className }: ColorDotProps) {
  return (
    <span
      aria-hidden="true"
      className={cx('inline-block h-2 w-2 shrink-0 rounded-dot bg-accent', className)}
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
        'inline-flex items-center border rounded-badge border-border bg-surface-muted px-badge-x py-badge-y text-style-code text-text-secondary',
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
                '-my-0.5 -mr-1 grid size-6 shrink-0 rounded-badge cursor-pointer place-items-center hover:bg-danger-soft hover:text-danger-text',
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

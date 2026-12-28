import { X, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { cx, focusRing } from './cx';

export type StatusTone = 'attention' | 'review' | 'danger' | 'limit' | 'run' | 'done' | 'quiet';

export const BADGE_SURFACES: Record<StatusTone, string> = {
  attention: 'bg-attention-soft text-attention-text',
  review: 'bg-review-soft text-review-text',
  danger: 'bg-danger-soft text-danger-text',
  limit: 'bg-limit-soft text-limit-text',
  run: 'bg-info-soft text-info-text',
  done: 'bg-success-soft text-success-text',
  quiet: 'bg-limit-soft text-limit-text',
};

export const TONE_BLOCKS: Record<StatusTone, string> = {
  attention: 'border-attention/35 bg-attention-soft',
  review: 'border-review/35 bg-review-soft',
  danger: 'border-danger/35 bg-danger-soft',
  limit: 'border-limit/35 bg-limit-soft',
  run: 'border-info/35 bg-info-soft',
  done: 'border-success/35 bg-success-soft',
  quiet: 'border-border bg-surface-elevated',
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

export function badgeLook(tone: StatusTone) {
  return cx('border rounded-badge', BADGE_SURFACES[tone], BADGE_EDGES[tone]);
}

export interface BadgeProps {
  tone?: StatusTone;
  icon?: LucideIcon;
  strong?: boolean;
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

export function Badge({ tone = 'quiet', icon: Icon, strong = false, children, className }: BadgeProps) {
  return (
    <span
      data-tone={tone}
      className={cx(
        'inline-flex items-center gap-1.5 px-badge-x py-badge-y text-fine leading-4 whitespace-nowrap',
        strong ? 'font-bold' : 'font-medium',
        badgeLook(tone),
        className,
      )}>
      {Icon && <Icon size={12} strokeWidth={2.5} aria-hidden className={cx('shrink-0', BADGE_ICONS[tone])} />}
      {children}
    </span>
  );
}

export interface CountBadgeProps {
  count: number;
  tone?: StatusTone;
  ariaHidden?: boolean;
  title?: string;
  className?: string;
}

export function CountBadge({ count, tone = 'quiet', ariaHidden, title, className }: CountBadgeProps) {
  return (
    <span
      aria-hidden={ariaHidden}
      title={title}
      className={cx('rounded-badge px-badge-x py-0.25 text-style-caption font-medium tabular-nums', BADGE_SURFACES[tone], className)}>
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

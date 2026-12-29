import type { ComponentPropsWithRef, ReactNode } from 'react';
import { TONE_BLOCKS, type StatusTone } from './Badge';
import { cx, focusRing } from './cx';

export interface ChipProps extends ComponentPropsWithRef<'button'> {
  selected?: boolean;
  leading?: ReactNode;
  tone?: StatusTone;
}

function chipLook(selected: boolean, tone: StatusTone | undefined): string {
  if (tone) return cx('text-text', TONE_BLOCKS[tone], selected && 'border-highlight-border ring-1 ring-highlight-border');
  return selected
    ? 'border-highlight-border bg-highlight text-on-highlight'
    : 'border-(--token-button-edge) bg-surface-elevated text-text-secondary hover:border-highlight-border hover:bg-hover';
}

export function Chip({ selected = false, leading, tone, children, className, ...rest }: ChipProps) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      className={cx(
        'touch-target inline-flex items-center gap-1.5 border rounded-control shadow-control px-control-sm-x py-control-sm-y text-style-caption font-medium whitespace-nowrap transition-colors cursor-pointer',
        chipLook(selected, tone),
        focusRing,
        className,
      )}
      {...rest}>
      {leading}
      {children}
    </button>
  );
}

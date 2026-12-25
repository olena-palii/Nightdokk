import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { cx, focusRing } from './cx';

export interface ChipProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  selected?: boolean;
  leading?: ReactNode;
}

export function Chip({ selected = false, leading, children, className, ...rest }: ChipProps) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      className={cx(
        'touch-target inline-flex items-center gap-1.5 border rounded-control shadow-control px-control-sm-x py-control-sm-y text-style-caption font-medium whitespace-nowrap transition-colors cursor-pointer',
        selected
          ? 'border-highlight-border bg-highlight text-on-highlight'
          : 'border-(--token-button-edge) bg-surface-elevated text-text-secondary hover:border-highlight-border hover:bg-hover',
        focusRing,
        className,
      )}
      {...rest}>
      {leading}
      {children}
    </button>
  );
}

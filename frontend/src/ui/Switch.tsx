import type { ButtonHTMLAttributes } from 'react';
import { cx, focusRing } from './cx';

export interface SwitchProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onChange' | 'role' | 'aria-checked'> {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}

export function Switch({ checked, onCheckedChange, disabled, className, ...rest }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onCheckedChange(!checked)}
      className={cx(
        'touch-target relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center border rounded-switch transition-colors disabled:cursor-not-allowed disabled:border-border disabled:bg-transparent',
        checked
          ? 'border-work bg-work enabled:hover:border-highlight-border enabled:hover:bg-highlight-border'
          : 'border-border-strong bg-surface-subtle hover:border-highlight-border',
        focusRing,
        className,
      )}
      {...rest}>
      <span
        aria-hidden="true"
        className={cx(
          'inline-block h-3.5 w-3.5 rounded-switch transition-transform',
          checked ? 'translate-x-4 bg-surface' : 'translate-x-0.5 bg-border-strong',
        )}
      />
    </button>
  );
}

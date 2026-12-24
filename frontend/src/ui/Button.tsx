import type { ComponentPropsWithRef } from 'react';
import { cx, focusRing } from './cx';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'success';
export type ButtonSize = 'sm' | 'md';

export interface ButtonProps extends ComponentPropsWithRef<'button'> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary: 'bg-primary text-on-primary font-semibold border-work enabled:hover:bg-primary-hover enabled:active:bg-primary-press',
  secondary:
    'bg-surface-elevated text-text border-border-strong enabled:hover:border-highlight-border enabled:hover:bg-hover enabled:active:bg-highlight',
  ghost:
    'bg-transparent text-text-secondary border-transparent enabled:hover:bg-hover enabled:hover:text-heading enabled:active:bg-highlight',
  success: 'bg-primary text-on-primary font-semibold border-work enabled:hover:bg-primary-hover enabled:active:bg-primary-press',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'px-2.5 py-1 text-style-caption font-medium',
  md: 'px-3.5 py-1.5 text-style-label',
};

export function Button({ variant = 'secondary', size = 'md', type = 'button', className, disabled, children, ...rest }: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled}
      className={cx(
        'touch-target inline-flex items-center justify-center gap-1.5 pointer-coarse:min-w-10 whitespace-nowrap border transition-colors cursor-pointer disabled:cursor-not-allowed disabled:border-border disabled:bg-transparent disabled:text-disabled',
        VARIANT_CLASSES[variant],
        SIZE_CLASSES[size],
        focusRing,
        className,
      )}
      {...rest}>
      {children}
    </button>
  );
}

export function BackButton({ destination, onBack }: { destination: string; onBack: () => void }) {
  return (
    <Button variant="ghost" size="sm" onClick={onBack}>
      ← Back to {destination}
    </Button>
  );
}

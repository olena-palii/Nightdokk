import type { ComponentPropsWithRef } from 'react';
import { cx, focusRing } from './cx';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'success' | 'danger';
export type ButtonSize = 'sm' | 'md';

export interface ButtonProps extends ComponentPropsWithRef<'button'> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'shadow-control bg-primary text-on-primary font-semibold border-work enabled:hover:bg-primary-hover enabled:active:bg-primary-press',
  secondary:
    'shadow-control bg-surface-elevated text-(--token-button-text) border-(--token-button-edge) enabled:hover:border-highlight-border enabled:hover:bg-hover enabled:active:bg-highlight',
  ghost:
    'bg-transparent text-text-secondary border-transparent enabled:hover:bg-hover enabled:hover:text-heading enabled:active:bg-highlight',
  success:
    'shadow-control bg-primary text-on-primary font-semibold border-work enabled:hover:bg-primary-hover enabled:active:bg-primary-press',
  danger: 'shadow-control bg-surface-elevated text-danger-action border-danger-action enabled:hover:bg-hover enabled:active:bg-highlight',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'px-control-sm-x py-control-sm-y text-style-caption font-medium',
  md: 'px-control-x py-control-y text-style-label',
};

export function Button({ variant = 'secondary', size = 'md', type = 'button', className, disabled, children, ...rest }: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled}
      className={cx(
        'touch-target inline-flex items-center justify-center gap-1.5 pointer-coarse:min-w-10 whitespace-nowrap border rounded-control transition-colors cursor-pointer disabled:cursor-not-allowed disabled:border-border disabled:bg-transparent disabled:text-disabled',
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

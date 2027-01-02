import type { ComponentPropsWithRef } from 'react';
import { cx, focusRing } from '@/ui';

export function SlimButton({ className, children, ...rest }: ComponentPropsWithRef<'button'>) {
  return (
    <button
      type="button"
      className={cx(
        'touch-target inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-control text-text-muted hover:text-heading',
        focusRing,
        className,
      )}
      {...rest}>
      {children}
    </button>
  );
}

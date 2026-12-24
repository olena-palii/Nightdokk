import type { InputHTMLAttributes, ComponentPropsWithRef } from 'react';
import { cx, focusRing } from './cx';

const fieldBase =
  'min-w-0 border rounded-control border-border-strong bg-surface-elevated px-field-x py-field-y text-style-body text-text placeholder:text-text-muted transition-colors hover:border-highlight-border focus:border-focus focus:ring-1 focus:ring-focus disabled:border-border disabled:text-disabled';

export type InputProps = InputHTMLAttributes<HTMLInputElement>;

export function Input({ className, ...rest }: InputProps) {
  return <input className={cx(fieldBase, focusRing, className)} {...rest} />;
}

export type TextAreaProps = ComponentPropsWithRef<'textarea'>;

export function TextArea({ className, ...rest }: TextAreaProps) {
  return <textarea className={cx(fieldBase, 'w-full resize-y', focusRing, className)} {...rest} />;
}

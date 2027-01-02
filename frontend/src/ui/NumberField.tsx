import { Minus, Plus } from 'lucide-react';
import { useLayoutEffect, useRef, useState, type InputHTMLAttributes, type KeyboardEvent } from 'react';
import { cx } from './cx';

const GROUP = '\u00A0';

const decimalsOf = (step: number): number => (String(step).split('.')[1] ?? '').length;

const groupInteger = (digits: string): string => digits.replace(/\B(?=(\d{3})+(?!\d))/g, GROUP);

export function formatNumber(value: number, decimals = 0): string {
  const [integer = '0', fraction = ''] = value.toFixed(decimals).split('.');
  const kept = fraction.replace(/0+$/, '');
  return kept ? `${groupInteger(integer)}.${kept}` : groupInteger(integer);
}

function cleanTyped(text: string, decimals: number): string {
  const unified = text.replaceAll(',', '.');
  let seenPoint = false;
  let fractionDigits = 0;
  let result = '';
  for (const char of unified) {
    if (char >= '0' && char <= '9') {
      if (seenPoint) {
        if (fractionDigits === decimals) continue;
        fractionDigits += 1;
      }
      result += char;
    } else if (char === '.' && decimals > 0 && !seenPoint) {
      seenPoint = true;
      result += char;
    }
  }
  return result;
}

function groupTyped(clean: string): string {
  const [integer = '', ...rest] = clean.split('.');
  const grouped = groupInteger(integer.replace(/^0+(?=\d)/, ''));
  return rest.length > 0 ? `${grouped}.${rest.join('')}` : grouped;
}

function caretAfter(text: string, count: number): number {
  if (count === 0) return 0;
  let seen = 0;
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] !== GROUP) seen += 1;
    if (seen === count) return index + 1;
  }
  return text.length;
}

export interface NumberFieldProps extends Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'value' | 'onChange' | 'type' | 'min' | 'max' | 'step' | 'prefix'
> {
  value: number;
  onChange: (value: number) => void;
  label: string;
  min?: number;
  max?: number;
  step?: number;
  prefix?: string;
  suffix?: string;
  blankZero?: boolean;
}

type KeyAction = { steps: number } | { to: number } | 'save' | 'revert' | null;

function keyAction(key: string, shift: boolean, min: number, max: number): KeyAction {
  if (key === 'Enter') return 'save';
  if (key === 'Escape') return 'revert';
  const steps = shift ? 10 : 1;
  if (key === 'ArrowUp') return { steps };
  if (key === 'ArrowDown') return { steps: -steps };
  if (key === 'Home' && Number.isFinite(min)) return { to: min };
  if (key === 'End' && Number.isFinite(max)) return { to: max };
  return null;
}

interface DraftOptions {
  value: number;
  onChange: (value: number) => void;
  min: number;
  max: number;
  step: number;
  blankZero: boolean;
}

function useNumberDraft({ value, onChange, min, max, step, blankZero }: DraftOptions) {
  const decimals = decimalsOf(step);
  const inputRef = useRef<HTMLInputElement>(null);
  const pendingCaret = useRef<number | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const clean = draft === null ? null : cleanTyped(draft, decimals);
  const typed = clean === null ? value : Number(clean);
  const invalid = clean !== null && ((clean === '' && !blankZero) || typed < min || typed > max);
  const saved = blankZero && value === 0 ? '' : formatNumber(value, decimals);

  useLayoutEffect(() => {
    if (pendingCaret.current === null || !inputRef.current) return;
    inputRef.current.setSelectionRange(pendingCaret.current, pendingCaret.current);
    pendingCaret.current = null;
  });

  const commit = (next: number) => {
    const clamped = Math.min(max, Math.max(min, Number(next.toFixed(decimals))));
    setDraft(null);
    if (clamped !== value) onChange(clamped);
  };
  const type = (raw: string, caret: number) => {
    const grouped = groupTyped(cleanTyped(raw, decimals));
    pendingCaret.current = caretAfter(grouped, cleanTyped(raw.slice(0, caret), decimals).length);
    setDraft(grouped);
  };
  const save = () => {
    if (clean === null) return;
    if (invalid) setDraft(null);
    else commit(typed);
  };
  return {
    inputRef,
    decimals,
    invalid,
    changed: draft !== null,
    shown: draft ?? saved,
    type,
    commit,
    save,
    reset: () => setDraft(null),
    stepBy: (steps: number) => commit((invalid ? value : typed) + steps * step),
  };
}

function StepButton({
  direction,
  label,
  disabled,
  onStep,
}: {
  direction: 'decrease' | 'increase';
  label: string;
  disabled: boolean;
  onStep: () => void;
}) {
  const Icon = direction === 'decrease' ? Minus : Plus;
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-label={`${direction === 'decrease' ? 'Decrease' : 'Increase'} ${label}`}
      disabled={disabled}
      onClick={onStep}
      className={cx(
        'touch-target inline-flex shrink-0 cursor-pointer items-center justify-center border-border px-2 text-text-muted transition-colors hover:text-heading disabled:cursor-not-allowed disabled:opacity-40',
        direction === 'decrease' ? 'border-r' : 'border-l',
      )}>
      <Icon aria-hidden="true" className="size-3.5" />
    </button>
  );
}

function Unit({ text, className }: { text: string | undefined; className: string }) {
  return text ? (
    <span aria-hidden="true" className={cx(className, 'text-text-muted')}>
      {text}
    </span>
  ) : null;
}

function spinbuttonAria(value: number, decimals: number, range: { min: number; max: number }, units: { prefix?: string; suffix?: string }) {
  const { min, max } = range;
  const { prefix = '', suffix = '' } = units;
  return {
    'aria-valuenow': value,
    'aria-valuemin': Number.isFinite(min) ? min : undefined,
    'aria-valuemax': Number.isFinite(max) ? max : undefined,
    'aria-valuetext': `${prefix}${formatNumber(value, decimals)}${suffix ? ` ${suffix}` : ''}`,
  };
}

const frameClass = (invalid: boolean) =>
  invalid
    ? 'border-danger focus-within:border-danger focus-within:ring-danger/15'
    : 'border-border-strong hover:border-highlight-border focus-within:border-focus focus-within:ring-focus/15';

export function NumberField({
  value,
  onChange,
  label,
  min = Number.NEGATIVE_INFINITY,
  max = Number.POSITIVE_INFINITY,
  step = 1,
  prefix,
  suffix,
  blankZero = false,
  className,
  onBlur,
  onKeyDown,
  ...rest
}: NumberFieldProps) {
  const field = useNumberDraft({ value, onChange, min, max, step, blankZero });
  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    onKeyDown?.(event);
    const action = event.defaultPrevented ? null : keyAction(event.key, event.shiftKey, min, max);
    if (!action || (action === 'revert' && !field.changed)) return;
    event.preventDefault();
    if (action === 'save') field.save();
    else if (action === 'revert') field.reset();
    else if ('to' in action) field.commit(action.to);
    else field.stepBy(action.steps);
  };

  return (
    <div
      className={cx(
        'inline-flex min-w-0 items-stretch overflow-hidden pointer-coarse:overflow-visible border rounded-control bg-surface-elevated transition-colors focus-within:ring-3',
        frameClass(field.invalid),
        className,
      )}>
      <StepButton direction="decrease" label={label} disabled={value <= min} onStep={() => field.stepBy(-1)} />
      <span
        className="flex min-w-0 flex-1 cursor-text items-baseline justify-end gap-1 px-field-x py-field-y"
        onClick={() => {
          field.inputRef.current?.focus();
        }}>
        <Unit text={prefix} className="text-style-body" />
        <input
          ref={field.inputRef}
          type="text"
          role="spinbutton"
          inputMode={field.decimals > 0 ? 'decimal' : 'numeric'}
          autoComplete="off"
          {...spinbuttonAria(value, field.decimals, { min, max }, { prefix, suffix })}
          aria-invalid={field.invalid || undefined}
          value={field.shown}
          onChange={(event) => field.type(event.target.value, event.target.selectionStart ?? event.target.value.length)}
          onBlur={(event) => {
            field.save();
            onBlur?.(event);
          }}
          onKeyDown={handleKeyDown}
          style={{ width: `${String(Math.max(field.shown.length, 1) + 0.5)}ch` }}
          className="min-w-0 max-w-full bg-transparent text-right text-style-body text-text tabular-nums outline-none"
          {...rest}
        />
        <Unit text={suffix} className="text-style-caption" />
      </span>
      <StepButton direction="increase" label={label} disabled={value >= max} onStep={() => field.stepBy(1)} />
    </div>
  );
}

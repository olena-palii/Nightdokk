import { ChevronDown } from 'lucide-react';
import { useCallback, useRef, useState } from 'react';
import { cx, focusRing } from './cx';
import { Popover } from './Popover';
import { SELECT_FIELD } from './Select';

export interface MultiSelectOption<T extends string> {
  value: T;
  label: string;
  count?: number;
}

export interface MultiSelectProps<T extends string> {
  label: string;
  values: readonly T[];
  onChange: (values: T[]) => void;
  options: readonly MultiSelectOption<T>[];
  className?: string;
}

export function MultiSelect<T extends string>({ label, values, onChange, options, className }: MultiSelectProps<T>) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const toggle = (value: T, checked: boolean) =>
    onChange(options.map((option) => option.value).filter((item) => (item === value ? checked : values.includes(item))));
  return (
    <>
      <button
        ref={trigger}
        type="button"
        aria-haspopup="true"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={cx('touch-target inline-flex cursor-pointer items-center gap-2 text-left', SELECT_FIELD, focusRing, className)}>
        <span className="min-w-0 flex-1 truncate">{label}</span>{' '}
        <span className="text-text-muted tabular-nums">
          {values.length} of {options.length}
        </span>
        <ChevronDown size={14} aria-hidden="true" className="shrink-0 text-text-muted" />
      </button>
      <Popover open={open} anchor={trigger} onClose={close} matchWidth role="group" aria-label={label} className="p-1">
        {options.map((option) => (
          <label
            key={option.value}
            className="flex min-h-11 cursor-pointer items-center gap-2 rounded-control px-3 py-1.5 text-style-body text-text hover:bg-hover sm:min-h-8">
            <input
              type="checkbox"
              checked={values.includes(option.value)}
              onChange={(event) => toggle(option.value, event.target.checked)}
            />
            <span className="min-w-0 flex-1">{option.label}</span>{' '}
            {option.count === undefined ? null : <span className="text-text-muted tabular-nums">{option.count}</span>}
          </label>
        ))}
      </Popover>
    </>
  );
}

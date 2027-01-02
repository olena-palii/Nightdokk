import { Check, ChevronDown } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type KeyboardEvent, type ReactNode } from 'react';
import { Badge } from './Badge';
import { cx, focusRing } from './cx';
import { Popover } from './Popover';

export interface SelectOption<T extends string> {
  value: T;
  label: string;
  icon?: ReactNode;
  tag?: string;
  note?: string;
}

export interface BoxOption<T extends string> extends SelectOption<T> {
  all?: 'none' | 'some' | 'every';
}

export type SelectButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'value' | 'onChange' | 'type'>;

interface SelectBoxProps<T extends string> extends SelectButtonProps {
  shown: Omit<SelectOption<string>, 'value'> | undefined;
  value: string;
  chosen: readonly T[];
  options: readonly BoxOption<T>[];
  onPick: (option: BoxOption<T>) => void;
  several?: boolean;
  quiet?: boolean;
  iconOnly?: boolean;
  listNote?: string;
}

const FIELD =
  'min-w-0 border rounded-control border-border-strong bg-surface-elevated px-field-x py-field-y text-style-body text-text transition-colors hover:border-highlight-border';
const QUIET = 'rounded-control px-1 py-0.5 text-style-caption whitespace-nowrap text-inherit font-[inherit]';
const QUIET_CHEVRON = 12;
const isChosen = <T extends string>({ value, all }: BoxOption<T>, chosen: readonly T[]) => (all ? all === 'every' : chosen.includes(value));
const TYPE_AHEAD_MS = 600;

function useTypeAhead<T extends string>(options: readonly SelectOption<T>[]) {
  const typed = useRef({ text: '', timer: 0 });
  return (key: string, from: number): number => {
    window.clearTimeout(typed.current.timer);
    typed.current.text += key.toLowerCase();
    typed.current.timer = window.setTimeout(() => (typed.current.text = ''), TYPE_AHEAD_MS);
    const text = typed.current.text;
    const ordered = [...options.keys()].map((_, step) => (from + (text.length === 1 ? 1 : 0) + step) % options.length);
    return ordered.find((index) => options[index]?.label.toLowerCase().startsWith(text)) ?? -1;
  };
}

type KeyAction =
  { kind: 'tab' | 'escape' | 'toggle' | 'choose' | 'none' } | { kind: 'move'; index: number } | { kind: 'type'; key: string };

function keyAction(key: string, open: boolean, cursor: number, count: number): KeyAction {
  const moves: Record<string, number> = {
    ArrowDown: Math.min(count - 1, cursor + 1),
    ArrowUp: Math.max(0, cursor - 1),
    Home: 0,
    End: count - 1,
    PageDown: Math.min(count - 1, cursor + 8),
    PageUp: Math.max(0, cursor - 8),
  };
  const index = moves[key];
  if (key === 'Tab') return { kind: 'tab' };
  if (key === 'Escape') return { kind: open ? 'escape' : 'none' };
  if (index !== undefined) return { kind: 'move', index };
  if (key === 'Enter' || key === ' ') return { kind: open ? 'choose' : 'toggle' };
  if (key.length === 1 && count > 0) return { kind: 'type', key };
  return { kind: 'none' };
}

interface ListProps<T extends string> {
  id: string;
  label: string | undefined;
  options: readonly BoxOption<T>[];
  chosen: readonly T[];
  several: boolean;
  active: number;
  trigger: React.RefObject<HTMLButtonElement | null>;
  onActive: (index: number) => void;
  onChoose: (index: number) => void;
  onClose: () => void;
  note: string | undefined;
}

function OptionText({ label, note }: { label: string; note: string | undefined }) {
  if (note === undefined) return <span className="min-w-0 flex-1 truncate">{label}</span>;
  return (
    <span className="min-w-0 flex-1">
      <span className="block truncate text-style-label">{label}</span>
      <span className="block truncate text-style-caption">{note}</span>
    </span>
  );
}

function OptionTag({ text }: { text: string | undefined }) {
  return text ? <Badge className="shrink-0">{text}</Badge> : null;
}

function OptionMark({ several, chosen, partly }: { several: boolean; chosen: boolean; partly: boolean }) {
  if (several) {
    return (
      <input
        type="checkbox"
        ref={(box) => {
          if (box) box.indeterminate = partly;
        }}
        checked={chosen}
        readOnly
        tabIndex={-1}
        aria-hidden
        className="pointer-events-none"
      />
    );
  }
  return chosen ? <Check size={14} aria-hidden="true" className="order-last shrink-0 text-accent-text" /> : null;
}

function SelectList<T extends string>(props: ListProps<T>) {
  const { id, label, options, chosen, several, active, trigger, onActive, onChoose, onClose, note } = props;
  return (
    <Popover
      open
      anchor={trigger}
      onClose={onClose}
      matchWidth
      takeFocus={false}
      id={id}
      role="listbox"
      aria-label={label}
      aria-multiselectable={several || undefined}
      aria-describedby={note ? `${id}-note` : undefined}
      className="flex min-w-40 flex-col gap-0.5 p-1">
      {options.length === 0 ? (
        <div role="presentation" className="px-3 py-2 text-style-caption text-text-muted">
          No options
        </div>
      ) : null}
      {options.map((option, index) => (
        <div
          key={option.all ? 'all' : `value:${option.value}`}
          id={`${id}-${String(index)}`}
          role="option"
          data-value={option.all ? undefined : option.value}
          aria-selected={isChosen(option, chosen)}
          data-active={index === active}
          onMouseDown={(event) => event.preventDefault()}
          onMouseMove={() => onActive(index)}
          onClick={() => onChoose(index)}
          className={cx(
            'flex min-h-11 shrink-0 cursor-pointer items-center gap-2 rounded-control px-3 py-1.5 text-style-body text-text sm:min-h-8',
            index === active && 'bg-hover',
          )}>
          <OptionMark several={several} chosen={isChosen(option, chosen)} partly={option.all === 'some'} />
          {option.icon}
          <OptionText label={option.label} note={option.note} />
          <OptionTag text={option.tag} />
        </div>
      ))}
      {note ? (
        <div role="presentation" id={`${id}-note`} className="max-w-56 border-t border-divider px-3 py-2 text-style-caption">
          {note}
        </div>
      ) : null}
    </Popover>
  );
}

function useSelectState<T extends string>({
  listId,
  chosen,
  options,
  onPick,
  several,
}: Pick<SelectBoxProps<T>, 'chosen' | 'options' | 'onPick' | 'several'> & { listId: string }) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const trigger = useRef<HTMLButtonElement>(null);
  const find = useTypeAhead(options);
  const selected = options.findIndex((option) => isChosen(option, chosen));
  const close = () => setOpen(false);
  useEffect(() => {
    if (!open) return undefined;
    const frame = requestAnimationFrame(() =>
      requestAnimationFrame(() => document.getElementById(`${listId}-${String(active)}`)?.scrollIntoView({ block: 'nearest' })),
    );
    return () => cancelAnimationFrame(frame);
  }, [listId, active, open]);
  const openList = (index = Math.max(selected, 0)) => {
    setActive(index);
    setOpen(true);
  };
  const choose = (index: number) => {
    const option = options[index];
    if (option) onPick(option);
    if (!several) close();
  };
  const run = (action: KeyAction) => {
    const cursor = open ? active : Math.max(selected, 0);
    const moveTo = (index: number) => (open ? setActive(index) : openList());
    const typeTo = (key: string) => {
      const match = find(key, cursor);
      if (match >= 0) (open ? setActive : several ? openList : choose)(match);
    };
    const handlers: Record<KeyAction['kind'], () => void> = {
      tab: close,
      escape: close,
      toggle: () => openList(),
      choose: () => choose(active),
      move: () => action.kind === 'move' && moveTo(action.index),
      type: () => action.kind === 'type' && typeTo(action.key),
      none: () => {},
    };
    handlers[action.kind]();
  };
  return { open, active, selected, trigger, close, openList, choose, setActive, run };
}

interface TriggerProps extends SelectButtonProps {
  value: string;
  shown: SelectBoxProps<string>['shown'];
  open: boolean;
  listId: string;
  active: number;
  quiet: boolean;
  iconOnly: boolean;
  triggerRef: React.RefObject<HTMLButtonElement | null>;
}

function SelectTrigger({ value, shown, open, listId, active, quiet, iconOnly, triggerRef, ...rest }: TriggerProps) {
  const { icon, label, note, tag } = shown ?? { label: '' };
  return (
    <button
      {...rest}
      ref={triggerRef}
      type="button"
      role="combobox"
      data-value={value}
      aria-haspopup="listbox"
      aria-expanded={open}
      aria-controls={open ? listId : undefined}
      aria-activedescendant={open ? `${listId}-${String(active)}` : undefined}
      className={cx(
        'touch-target inline-flex w-full cursor-pointer items-center gap-1.5 text-left disabled:cursor-not-allowed disabled:border-border disabled:text-disabled',
        quiet ? cx(QUIET, 'hover:bg-hover') : cx(FIELD, 'pr-8'),
        focusRing,
      )}>
      {icon}
      {iconOnly ? <span className="sr-only">{label}</span> : <OptionText label={label} note={note} />}
      <OptionTag text={tag} />
      <ChevronDown
        size={quiet ? QUIET_CHEVRON : 14}
        aria-hidden="true"
        className={cx('shrink-0 text-text-muted', !quiet && 'pointer-events-none absolute right-2.5')}
      />
    </button>
  );
}

export function QuietValue({ icon, label }: Pick<SelectOption<string>, 'icon' | 'label'>) {
  return (
    <span className="inline-flex shrink-0 items-center">
      <span className={cx('inline-flex items-center gap-1.5', QUIET)}>
        {icon}
        <OptionText label={label} note={undefined} />
        <ChevronDown size={QUIET_CHEVRON} aria-hidden="true" className="invisible shrink-0" />
      </span>
    </span>
  );
}

export function SelectBox<T extends string>(props: SelectBoxProps<T>) {
  const {
    shown,
    value,
    chosen,
    options,
    onPick,
    several = false,
    quiet = false,
    iconOnly = false,
    className,
    disabled,
    listNote,
    ...rest
  } = props;
  const listId = useId();
  const state = useSelectState({ listId, chosen, options, onPick, several });
  const { open, active, selected, trigger } = state;

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled || event.altKey || event.ctrlKey || event.metaKey) return;
    const action = keyAction(event.key, open, open ? active : Math.max(selected, 0), options.length);
    if (action.kind !== 'tab' && action.kind !== 'none') event.preventDefault();
    if (action.kind === 'escape') event.nativeEvent.stopPropagation();
    state.run(action);
  };

  return (
    <span className={cx('relative inline-flex items-center', className)}>
      <SelectTrigger
        {...rest}
        value={value}
        shown={shown}
        open={open}
        listId={listId}
        active={active}
        quiet={quiet}
        iconOnly={iconOnly}
        triggerRef={trigger}
        disabled={disabled}
        onClick={() => (open ? state.close() : state.openList())}
        onKeyDown={onKeyDown}
      />
      {open ? (
        <SelectList
          id={listId}
          label={rest['aria-label']}
          options={options}
          chosen={chosen}
          several={several}
          active={active}
          trigger={trigger}
          onActive={state.setActive}
          onChoose={state.choose}
          onClose={state.close}
          note={listNote}
        />
      ) : null}
    </span>
  );
}

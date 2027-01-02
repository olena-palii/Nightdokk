import { Ellipsis, type LucideIcon } from 'lucide-react';
import { useCallback, useRef, useState, type KeyboardEvent } from 'react';
import { CountBadge } from './Badge';
import { Button } from './Button';
import { cx } from './cx';
import { Popover } from './Popover';

export interface ActionMenuItem {
  id: string;
  label: string;
  icon?: LucideIcon;
  count?: number;
  onSelect: () => void;
}

export interface ActionMenuProps {
  label: string;
  items: readonly ActionMenuItem[];
  trigger?: LucideIcon;
}

function nextItemIndex(key: string, index: number, length: number): number | undefined {
  switch (key) {
    case 'ArrowDown':
      return (index + 1) % length;
    case 'ArrowUp':
      return (index - 1 + length) % length;
    case 'Home':
      return 0;
    case 'End':
      return length - 1;
    default:
      return undefined;
  }
}

function moveFocus(event: KeyboardEvent<HTMLDivElement>) {
  const items = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]')];
  const index = items.findIndex((item) => item === document.activeElement);
  const next = nextItemIndex(event.key, index, items.length);
  if (next === undefined) return;
  event.preventDefault();
  items[next]?.focus();
}

export function ActionMenu({ label, items, trigger: TriggerIcon = Ellipsis }: ActionMenuProps) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);

  return (
    <>
      <Button
        ref={trigger}
        size="sm"
        variant="ghost"
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}>
        <TriggerIcon size={16} aria-hidden />
      </Button>
      <Popover open={open} anchor={trigger} onClose={close} align="end">
        <div role="menu" aria-label={label} onKeyDown={moveFocus} className="flex max-h-80 min-w-48 flex-col gap-0.5 overflow-y-auto p-1">
          {items.map(({ id, label: name, icon: Icon, count, onSelect }) => (
            <button
              key={id}
              type="button"
              role="menuitem"
              onClick={() => {
                trigger.current?.focus();
                close();
                onSelect();
              }}
              className={cx(
                'flex min-h-11 cursor-pointer items-center gap-2 rounded-control px-3 py-1.5 text-left text-style-body text-text sm:min-h-8',
                'hover:bg-hover focus-visible:focus-outline-inset',
              )}>
              {Icon ? <Icon size={14} aria-hidden className="shrink-0 text-text-muted" /> : null}
              <span className="min-w-0 flex-1">{name}</span>
              {count === undefined ? null : <CountBadge count={count} />}
            </button>
          ))}
        </div>
      </Popover>
    </>
  );
}

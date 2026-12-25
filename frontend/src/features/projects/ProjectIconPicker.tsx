import { ChevronDown, Folder, icons, Search, type LucideIcon } from 'lucide-react';
import { useRef, useState } from 'react';
import type { ProjectIcon } from '@/domain/types';
import { Button, Dialog, Input, cx, focusRing } from '@/ui';

const favorites: ProjectIcon[] = [
  'Layers',
  'ChartLine',
  'Headphones',
  'Folder',
  'Code',
  'Bot',
  'Database',
  'Globe',
  'Rocket',
  'Phone',
  'Box',
  'Star',
  'Terminal',
  'GitBranch',
  'Cpu',
  'Sparkles',
];
const catalog = [...new Set([...favorites, ...Object.keys(icons)])];
const batchSize = 80;

const iconsByName: Readonly<Record<string, LucideIcon | undefined>> = icons;

export function projectIcon(icon: ProjectIcon): LucideIcon {
  return iconsByName[icon] ?? Folder;
}

export function iconLabel(icon: ProjectIcon) {
  return icon.replace(/([a-z0-9])([A-Z0-9])/g, '$1 $2');
}

interface ProjectIconPickerProps {
  label: string;
  value: ProjectIcon;
  onChange: (icon: ProjectIcon) => void;
}

export function ProjectIconPicker({ label, value, onChange }: ProjectIconPickerProps) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const Current = projectIcon(value);
  function close() {
    setOpen(false);
    trigger.current?.focus();
  }
  return (
    <>
      <Button
        size="sm"
        aria-haspopup="dialog"
        aria-label={`${label}: ${iconLabel(value)}`}
        title={`Change ${label}`}
        onClick={(event) => {
          trigger.current = event.currentTarget;
          setOpen(true);
        }}>
        <Current size={17} aria-hidden />
        <ChevronDown size={12} aria-hidden />
      </Button>
      <Dialog open={open} title={label} onClose={close}>
        <IconLibrary
          value={value}
          onChange={(icon) => {
            onChange(icon);
            close();
          }}
        />
      </Dialog>
    </>
  );
}

function IconLibrary({ value, onChange }: Pick<ProjectIconPickerProps, 'value' | 'onChange'>) {
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(batchSize);
  const search = query.toLowerCase().replace(/[\s_-]/g, '');
  const matches = search
    ? catalog
        .filter((name) => name.toLowerCase().includes(search))
        .sort((a, b) => a.toLowerCase().indexOf(search) - b.toLowerCase().indexOf(search) || a.length - b.length)
    : [value, ...catalog.filter((name) => name !== value)];
  const Current = projectIcon(value);

  return (
    <div className="space-y-3">
      <div className="relative">
        <Search size={16} aria-hidden className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
        <Input
          autoFocus
          type="search"
          aria-label="Search icons"
          placeholder="Search icons by name…"
          className="w-full pl-9"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setLimit(batchSize);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              if (matches[0]) onChange(matches[0]);
            }
          }}
        />
      </div>
      <div className="flex items-center justify-between gap-2 text-style-caption">
        <span className="flex min-w-0 items-center gap-2">
          <Current size={16} aria-hidden className="shrink-0" />
          <span className="truncate">{iconLabel(value)}</span>
        </span>
        <span role="status" className="shrink-0">
          {matches.length} {matches.length === 1 ? 'icon' : 'icons'}
        </span>
      </div>
      <div
        key={search}
        className="h-[min(21rem,calc(var(--visible-height,100dvh)/2))] overflow-y-auto overscroll-contain p-1"
        onScroll={(event) => {
          const { scrollHeight, scrollTop, clientHeight } = event.currentTarget;
          if (limit < matches.length && scrollHeight - scrollTop - clientHeight < 120) {
            setLimit(limit + batchSize);
          }
        }}>
        <div className="grid grid-cols-5 gap-1 sm:grid-cols-8">
          {matches.slice(0, limit).map((icon) => {
            const Glyph = projectIcon(icon);
            const name = iconLabel(icon);
            return (
              <button
                key={icon}
                type="button"
                title={name}
                aria-label={name}
                aria-pressed={icon === value}
                className={cx(
                  'grid h-11 cursor-pointer rounded-control place-items-center',
                  icon === value ? 'bg-primary text-on-primary' : 'text-text-secondary hover:bg-hover hover:text-on-highlight',
                  focusRing,
                )}
                onClick={() => onChange(icon)}>
                <Glyph size={21} aria-hidden />
              </button>
            );
          })}
        </div>
        {matches.length === 0 && <p className="py-12 text-center text-style-body text-text-muted">No icons found. Try another name.</p>}
      </div>
    </div>
  );
}

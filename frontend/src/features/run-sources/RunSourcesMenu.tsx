import { SlidersHorizontal } from 'lucide-react';
import { useRef, useState } from 'react';
import type { RunSourceFilter } from '@/domain/format';
import { Button, Popover } from '@/ui';

export type RunSourceVisibility = Record<RunSourceFilter, boolean>;

export const DEFAULT_RUN_SOURCES: RunSourceVisibility = {
  working: true,
  external: true,
  manager: false,
  blind_test: false,
};

const SOURCE_OPTIONS: readonly { id: RunSourceFilter; label: string; hint?: string }[] = [
  { id: 'working', label: 'Nightdokk working runs' },
  { id: 'external', label: 'Claude Desktop & external apps', hint: 'Sessions tab' },
  { id: 'manager', label: 'Manager bots', hint: 'Sessions tab' },
  { id: 'blind_test', label: 'Blind tests' },
];

export function RunSourcesMenu({
  value,
  counts,
  onChange,
}: {
  value: RunSourceVisibility;
  counts: Record<RunSourceFilter, number>;
  onChange: (next: RunSourceVisibility) => void;
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);

  const activeCount = SOURCE_OPTIONS.filter((opt) => value[opt.id]).length;

  return (
    <>
      <Button
        ref={trigger}
        size="sm"
        variant="secondary"
        aria-haspopup="true"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}>
        <SlidersHorizontal size={14} aria-hidden />
        <span>
          Sources ({activeCount}/{SOURCE_OPTIONS.length})
        </span>
      </Button>
      <Popover
        open={open}
        anchor={trigger}
        onClose={() => setOpen(false)}
        align="end"
        role="group"
        aria-label="Visible run sources"
        className="w-72 p-2">
        <p className="px-2 py-1 text-style-overline text-text-muted">Show in Agents</p>
        <div className="mt-1 space-y-0.5">
          {SOURCE_OPTIONS.map((option) => (
            <label
              key={option.id}
              className="flex cursor-pointer items-start rounded-control justify-between gap-2 px-2 py-1.5 text-style-caption transition-colors hover:bg-hover">
              <span className="flex items-start gap-2">
                <input
                  type="checkbox"
                  checked={value[option.id]}
                  onChange={(event) => onChange({ ...value, [option.id]: event.target.checked })}
                  className="mt-0.5 accent-work"
                />
                <span className="min-w-0">
                  <span className="block text-text">{option.label}</span>
                  {option.hint ? <span className="block text-text-faint">{option.hint}</span> : null}
                </span>
              </span>
              <span className="shrink-0 tabular-nums text-text-faint">{counts[option.id]}</span>
            </label>
          ))}
        </div>
      </Popover>
    </>
  );
}

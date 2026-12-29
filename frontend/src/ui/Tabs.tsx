import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useLayoutEffect, useState, type KeyboardEvent, type ReactNode } from 'react';
import { CountBadge } from './Badge';
import { cx, focusRing } from './cx';
import { InPageHead } from './PageFrame';

export interface TabItem<T extends string> {
  id: T;
  label: string;
  shortLabel?: string;
  count?: number;
  icon?: ReactNode;
  atEnd?: boolean;
}

export interface TabsProps<T extends string> {
  label: string;
  tabs: readonly TabItem<T>[];
  value: T;
  onChange: (tab: T) => void;
  className?: string;
  placement?: 'page' | 'head';
}

export function nextTabIndex(key: string, index: number, length: number): number | undefined {
  switch (key) {
    case 'ArrowRight':
      return (index + 1) % length;
    case 'ArrowLeft':
      return (index - 1 + length) % length;
    case 'Home':
      return 0;
    case 'End':
      return length - 1;
    default:
      return undefined;
  }
}

function centerSelected(row: HTMLElement) {
  const tab = row.querySelector('[aria-selected="true"]');
  if (!tab) return;
  const [outer, inner] = [row.getBoundingClientRect(), tab.getBoundingClientRect()];
  row.scrollLeft += inner.left - outer.left - (outer.width - inner.width) / 2;
}

function hiddenSides(row: HTMLElement): string {
  const rest = row.scrollWidth - row.clientWidth - row.scrollLeft;
  return [row.scrollLeft > 1 && 'start', rest > 1 && 'end'].filter(Boolean).join(' ');
}

function useSelectedInView(value: string) {
  const [row, setRow] = useState<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    if (!row) return undefined;
    const mark = () => (row.dataset.more = hiddenSides(row));
    const show = () => {
      centerSelected(row);
      mark();
    };
    show();
    row.addEventListener('scroll', mark, { passive: true });
    const observer = new ResizeObserver(show);
    for (const element of [row, ...row.children]) observer.observe(element);
    return () => {
      row.removeEventListener('scroll', mark);
      observer.disconnect();
    };
  }, [row, value]);
  return setRow;
}

function MoreMark({ side }: { side: 'start' | 'end' }) {
  const Icon = side === 'start' ? ChevronLeft : ChevronRight;
  return (
    <span aria-hidden data-side={side} className="tab-more rounded-control border border-border bg-surface-elevated text-heading">
      <Icon size={16} />
    </span>
  );
}

export function Tabs<T extends string>({ label, tabs, value, onChange, className, placement = 'page' }: TabsProps<T>) {
  const stripRef = useSelectedInView(value);
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (tabs.length === 0 || event.altKey || event.ctrlKey || event.metaKey) return;
    const nextIndex = nextTabIndex(
      event.key,
      tabs.findIndex((tab) => tab.id === value),
      tabs.length,
    );
    if (nextIndex === undefined) return;
    event.preventDefault();
    const nextTab = tabs[nextIndex];
    if (!nextTab) return;
    event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[nextIndex]?.focus();
    onChange(nextTab.id);
  }

  const strip = (
    <div
      ref={stripRef}
      role="tablist"
      aria-label={label}
      onKeyDown={onKeyDown}
      className={cx(
        'tab-strip scroll-surface flex items-center gap-tab-gap @max-[42rem]:gap-tab-gap-narrow overflow-x-auto overflow-y-hidden',
        className,
      )}>
      <MoreMark side="start" />
      {tabs.map((tab) => {
        const selected = tab.id === value;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(tab.id)}
            className={cx(
              'touch-target relative inline-flex shrink-0 items-center gap-1.5 border-b-(length:--token-tab-line) rounded-t-tab px-tab-x pt-tab-top pb-tab-bottom text-style-label transition-colors cursor-pointer',
              selected
                ? 'tab-selected bg-tab-current font-semibold text-tab-current-text'
                : 'border-transparent text-text-secondary hover:border-border-strong hover:text-heading',
              tab.atEnd && 'ml-auto',
              focusRing,
            )}>
            {tab.icon}
            {tab.shortLabel === undefined ? (
              <span>{tab.label}</span>
            ) : (
              <>
                <span className="@max-[30rem]:sr-only">{tab.label}</span>
                <span aria-hidden className="hidden @max-[30rem]:inline">
                  {tab.shortLabel}
                </span>
              </>
            )}
            {tab.count === undefined ? null : <CountBadge count={tab.count} />}
          </button>
        );
      })}
      <MoreMark side="end" />
    </div>
  );
  return placement === 'head' ? <InPageHead>{strip}</InPageHead> : strip;
}

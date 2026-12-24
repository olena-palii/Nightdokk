import { useLayoutEffect, useState, type KeyboardEvent } from 'react';
import { CountBadge, type StatusTone } from './Badge';
import { cx, focusRing } from './cx';
import { InPageHead } from './PageFrame';

export interface TabItem<T extends string> {
  id: T;
  label: string;
  shortLabel?: string;
  count?: number;
  tone?: StatusTone;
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

function useSelectedInView(value: string) {
  const [row, setRow] = useState<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    if (!row) return undefined;
    centerSelected(row);
    const observer = new ResizeObserver(() => centerSelected(row));
    for (const element of [row, ...row.children]) observer.observe(element);
    return () => observer.disconnect();
  }, [row, value]);
  return setRow;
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
        'tab-strip scroll-shadow-page flex items-center gap-tab-gap @max-[42rem]:gap-tab-gap-narrow overflow-x-auto overflow-y-hidden',
        className,
      )}>
      {tabs.map((tab) => {
        const selected = tab.id === value;
        const countTone = tab.count && tab.count > 0 && tab.tone ? tab.tone : 'quiet';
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
              focusRing,
            )}>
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
            {tab.count === undefined ? null : <CountBadge count={tab.count} tone={countTone} />}
          </button>
        );
      })}
    </div>
  );
  return placement === 'head' ? <InPageHead>{strip}</InPageHead> : strip;
}

import type { CSSProperties, ReactNode } from 'react';
import { cx } from './cx';
import { SplitHandle, useStoredShare, type SplitRange } from './SplitHandle';

const LIST_LEFT_PX = 80;

export const coverColumns = 'lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]';
export const coveredList = 'lg:col-span-2 lg:col-start-1 lg:row-start-1';
export const uncoveredWidth = 'lg:w-[calc(100%/2.15)] lg:pr-3';
const coverMargin = 'lg:ml-[calc(var(--cover)*(80px-100%/1.15))]';

export interface CoverPaneProps {
  label: string;
  storageKey: string;
  children: ReactNode;
}

function uncoveredPx(handle: HTMLElement): number {
  const grid = handle.parentElement?.parentElement;
  return grid ? Number.parseFloat(getComputedStyle(grid).gridTemplateColumns) || 0 : 0;
}

export function CoverPane({ label, storageKey, children }: CoverPaneProps) {
  const [cover, setCover] = useStoredShare(storageKey, 0);
  const measure = (handle: HTMLElement): SplitRange => {
    const max = uncoveredPx(handle) - LIST_LEFT_PX;
    return { now: cover * max, min: 0, max, whole: max };
  };
  const style: CSSProperties & Record<'--cover', number> = { '--cover': cover };
  return (
    <div
      data-covers=""
      style={style}
      className={cx('relative flex min-h-0 min-w-0 flex-col rounded-panel lg:col-start-2 lg:row-start-1 lg:shadow-overlay', coverMargin)}>
      <SplitHandle
        label={label}
        title="Drag to widen over the list, double-click to reset"
        share={cover}
        grows="left"
        measure={measure}
        onChange={setCover}
        onReset={() => setCover(0)}
        className="left-0 z-10 max-lg:hidden"
      />
      {children}
    </div>
  );
}

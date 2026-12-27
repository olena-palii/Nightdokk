import type { CSSProperties, ReactNode } from 'react';
import { cx } from './cx';
import { SplitHandle, useStoredShare, type SplitRange } from './SplitHandle';

const LIST_LEFT_PX = 80;

export const coverColumns = 'lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]';
const coverMargin = 'lg:ml-[calc(var(--cover)*(80px-100%/1.15))]';

export interface CoverPaneProps {
  label: string;
  storageKey: string;
  children: ReactNode;
}

export function CoverPane({ label, storageKey, children }: CoverPaneProps) {
  const [cover, setCover] = useStoredShare(storageKey, 0);
  const measure = (handle: HTMLElement): SplitRange => {
    const list = handle.parentElement?.previousElementSibling;
    const max = (list?.getBoundingClientRect().width ?? 0) - LIST_LEFT_PX;
    return { now: cover * max, min: 0, max, whole: max };
  };
  const style: CSSProperties & Record<'--cover', number> = { '--cover': cover };
  return (
    <div style={style} className={cx('relative flex min-h-0 min-w-0 flex-col', coverMargin)}>
      <SplitHandle
        label={label}
        title="Drag to widen over the list, double-click to reset"
        share={cover}
        grows="left"
        measure={measure}
        onChange={setCover}
        onReset={() => setCover(0)}
        className={cx('-left-4 max-lg:hidden', cover > 0 && 'bg-surface')}
      />
      {children}
    </div>
  );
}

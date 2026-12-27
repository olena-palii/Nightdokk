import type { ReactNode } from 'react';
import { cx, focusRing } from './cx';

function showEnd(region: HTMLDivElement | null) {
  if (region) region.scrollLeft = region.scrollWidth;
}

export interface TableScrollProps {
  label: string;
  className?: string;
  startAt?: 'start' | 'end';
  children: ReactNode;
}

export function TableScroll({ label, className, startAt = 'start', children }: TableScrollProps) {
  return (
    <div
      ref={startAt === 'end' ? showEnd : undefined}
      role="region"
      aria-label={label}
      tabIndex={0}
      data-table-scroll=""
      className={cx('scroll-surface overflow-x-auto', focusRing, className)}>
      {children}
    </div>
  );
}

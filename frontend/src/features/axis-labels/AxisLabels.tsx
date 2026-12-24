import { useLayoutEffect, useRef, useState } from 'react';
import { cx } from '@/ui';
import { clearOfEachOther, labelBoxes } from './axisLayout';

export interface AxisLabel {
  key: string;
  text: string;
  dateTime?: string;
}

function useShownLabels(texts: string) {
  const row = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState<ReadonlySet<number> | null>(null);
  useLayoutEffect(() => {
    const element = row.current;
    if (!element) return undefined;
    const measure = () => {
      const labels = [...element.querySelectorAll('time')].map((label) => label.getBoundingClientRect().width);
      const gap = Number.parseFloat(getComputedStyle(element).columnGap) || 0;
      const boxes = labelBoxes({ width: element.clientWidth, columns: labels.length, gap }, labels);
      setShown(new Set(clearOfEachOther(boxes) ? boxes.map((box) => box.index) : [labels.length - 1]));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [texts]);
  return { row, shown };
}

export function AxisLabels({ labels, className }: { labels: readonly AxisLabel[]; className?: string }) {
  const { row, shown } = useShownLabels(labels.map((label) => label.text).join('|'));
  return (
    <div
      ref={row}
      aria-hidden
      data-axis-labels=""
      className={cx('grid', className)}
      style={{ gridTemplateColumns: `repeat(${String(labels.length)}, minmax(0, 1fr))` }}>
      {labels.map((label, index) => (
        <span key={label.key} className="flex min-w-0 justify-center">
          <time
            dateTime={label.dateTime}
            className={cx('text-style-caption whitespace-nowrap', shown?.has(index) === false && 'invisible')}>
            {label.text}
          </time>
        </span>
      ))}
    </div>
  );
}

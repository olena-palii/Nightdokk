import { useCallback, useLayoutEffect, useState } from 'react';

const MIN_COLUMN_PX = 44;

export function useHistoryScroll(columns: number) {
  const [region, setRegion] = useState<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(0);
  const [first, setFirst] = useState(0);
  const fitting = width > 0 ? Math.max(1, Math.floor(width / MIN_COLUMN_PX)) : columns;
  const shown = Math.min(columns, fitting);
  const step = width / fitting;

  useLayoutEffect(() => {
    if (!region) return undefined;
    const measure = () => setWidth(region.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(region);
    return () => observer.disconnect();
  }, [region]);

  const readPlace = useCallback(() => {
    if (region && step > 0) setFirst(Math.round(region.scrollLeft / step));
  }, [region, step]);

  useLayoutEffect(() => {
    if (!region) return;
    region.scrollLeft = region.scrollWidth;
    readPlace();
  }, [region, columns, readPlace]);

  const turn = (direction: -1 | 1) => {
    const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    region?.scrollBy({ left: direction * shown * step, behavior: smooth ? 'smooth' : 'auto' });
  };
  const start = Math.min(first, columns - shown);
  return { setRegion, readPlace, turn, shown, start, scrolls: columns > shown };
}

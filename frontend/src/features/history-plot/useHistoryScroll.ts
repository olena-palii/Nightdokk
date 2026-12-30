import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { useMediaQuery } from '@/ui';

const MIN_COLUMN_PX = 44;

export function useHistoryScroll(columns: number) {
  const [region, setRegion] = useState<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(0);
  const [first, setFirst] = useState(0);
  const still = useMediaQuery('(prefers-reduced-motion: reduce)');
  const place = useRef({ first: 0, newest: true });
  const opened = useRef<{ region: HTMLDivElement; columns: number } | null>(null);
  const fitting = width > 0 ? Math.max(1, Math.floor(width / MIN_COLUMN_PX)) : columns;
  const shown = Math.min(columns, fitting);

  useLayoutEffect(() => {
    if (!region) return undefined;
    const measure = () => setWidth(region.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(region);
    return () => observer.disconnect();
  }, [region]);

  const readPlace = useCallback(() => {
    if (!region || region.scrollWidth === 0) return;
    const leftmost = Math.round((region.scrollLeft * columns) / region.scrollWidth);
    place.current = { first: leftmost, newest: leftmost + shown >= columns };
    setFirst(leftmost);
  }, [region, columns, shown]);

  useLayoutEffect(() => {
    if (!region || width === 0) return;
    const reopened = opened.current?.region !== region || opened.current.columns !== columns;
    opened.current = { region, columns };
    const toNewest = reopened || place.current.newest;
    region.scrollLeft = toNewest ? region.scrollWidth : (place.current.first * region.scrollWidth) / columns;
    readPlace();
  }, [region, columns, width, readPlace]);

  const turn = (direction: -1 | 1) => {
    region?.scrollBy({ left: direction * region.clientWidth, behavior: still ? 'auto' : 'smooth' });
  };
  const start = Math.min(first, columns - shown);
  return { setRegion, readPlace, turn, shown, start, scrolls: columns > shown };
}

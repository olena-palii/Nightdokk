import { useLayoutEffect, useRef, useState } from 'react';
import { clearFromTheLast } from './axisLayout';

export function useClearLabels<T extends HTMLElement>(texts: string) {
  const container = useRef<T>(null);
  const [shown, setShown] = useState<ReadonlySet<number> | null>(null);
  useLayoutEffect(() => {
    const element = container.current;
    if (!element) return undefined;
    const measure = () => {
      const boxes = [...element.querySelectorAll('[data-chart-value]')].map((label) => label.getBoundingClientRect());
      setShown(clearFromTheLast(boxes));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [texts]);
  return { container, shown };
}

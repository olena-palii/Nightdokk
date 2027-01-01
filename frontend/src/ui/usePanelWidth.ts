import { useState, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';
import { clampWidth, dragWidth, keyedWidth, readStored, writeStored } from './widthResize';

export function usePanelWidth(key: string, panel: RefObject<HTMLElement | null>) {
  const [width, setWidth] = useState(() => {
    const stored = readStored(key);
    return typeof stored === 'number' ? stored : null;
  });
  const shown = () => panel.current?.getBoundingClientRect().width ?? 0;
  const update = (next: number) => {
    const clamped = clampWidth(next, panel.current?.parentElement?.clientWidth ?? next);
    setWidth(clamped);
    writeStored(key, clamped);
  };
  return {
    width,
    onPointerDown: (event: PointerEvent<HTMLElement>) => dragWidth(event, shown(), update),
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      const next = keyedWidth(event, shown());
      if (next !== null) update(next);
    },
  };
}

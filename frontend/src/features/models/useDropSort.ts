import { useState, type KeyboardEvent, type PointerEvent } from 'react';
import { followPointer } from '@/ui/followPointer';

const KEY_STEPS: Record<string, number> = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 };

function indexUnder(group: string, { clientX, clientY }: { clientX: number; clientY: number }): number | undefined {
  const item = document.elementFromPoint(clientX, clientY)?.closest<HTMLElement>(`[data-sort="${group}"]`);
  return item ? Number(item.dataset.index) : undefined;
}

export function useDropSort(group: string, move: (from: number, to: number) => void) {
  const [over, setOver] = useState<number | null>(null);
  const drag = (from: number) => (event: PointerEvent<HTMLElement>) => {
    if (event.button !== 0) return;
    followPointer(event, (moved) => setOver(indexUnder(group, moved) ?? null));
    const handle = event.currentTarget;
    const drop = (ended: globalThis.PointerEvent) => {
      handle.removeEventListener('pointerup', drop);
      handle.removeEventListener('pointercancel', drop);
      setOver(null);
      const to = ended.type === 'pointerup' ? indexUnder(group, ended) : undefined;
      if (to !== undefined && to !== from) move(from, to);
    };
    handle.addEventListener('pointerup', drop);
    handle.addEventListener('pointercancel', drop);
  };
  const press = (from: number) => (event: KeyboardEvent<HTMLElement>) => {
    const step = KEY_STEPS[event.key];
    if (step === undefined) return;
    event.preventDefault();
    move(from, from + step);
  };
  return {
    item: (index: number) => ({ 'data-sort': group, 'data-index': index, 'data-over': over === index ? '' : undefined }),
    handle: (index: number) => ({ onPointerDown: drag(index), onKeyDown: press(index) }),
  };
}

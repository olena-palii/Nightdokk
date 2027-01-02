import type { KeyboardEvent, PointerEvent } from 'react';
import { cx, focusRing } from './cx';
import { followPointer } from './followPointer';

export const MIN_WIDTH = 320;
export const KEY_STEP = 32;

export const clampWidth = (width: number, max: number): number => Math.round(Math.min(Math.max(width, MIN_WIDTH), max));

export function readStored(key: string): unknown {
  try {
    return JSON.parse(window.sessionStorage.getItem(key) ?? 'null') as unknown;
  } catch {
    return null;
  }
}

export function writeStored(key: string, value: unknown): void {
  try {
    window.sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    return;
  }
}

export function dragWidth(event: PointerEvent<HTMLElement>, from: number, onWidth: (width: number) => void): void {
  const startX = event.clientX;
  followPointer(event, (moved) => onWidth(from + startX - moved.clientX));
}

export function keyedWidth(event: KeyboardEvent<HTMLElement>, from: number): number | null {
  const step = event.key === 'ArrowLeft' ? KEY_STEP : event.key === 'ArrowRight' ? -KEY_STEP : 0;
  if (!step) return null;
  event.preventDefault();
  return from + step;
}

export function WidthGrip({
  label,
  onPointerDown,
  onKeyDown,
}: {
  label: string;
  onPointerDown: (event: PointerEvent<HTMLElement>) => void;
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
}) {
  return (
    <button
      type="button"
      aria-label={`Resize width of ${label}`}
      title="Drag left or right; arrow keys work too"
      onPointerDown={onPointerDown}
      onKeyDown={onKeyDown}
      className={cx(
        'absolute top-1/2 -left-1.5 z-10 grid h-24 w-4 -translate-y-1/2 cursor-ew-resize touch-none place-items-center text-text-muted hover:text-accent-text',
        focusRing,
      )}>
      <span className="h-12 w-1 bg-current" />
    </button>
  );
}

import { useState, type KeyboardEvent, type PointerEvent } from 'react';
import { cx, focusRing } from './cx';
import { followPointer } from './followPointer';

const KEY_STEP_PX = 32;

export function useStoredShare(key: string, initial: number): [number, (share: number) => void] {
  const [share, setShare] = useState(() => {
    try {
      const kept = Number.parseFloat(window.localStorage.getItem(key) ?? '');
      return kept >= 0 && kept <= 1 ? kept : initial;
    } catch {
      return initial;
    }
  });
  const update = (next: number) => {
    setShare(next);
    try {
      window.localStorage.setItem(key, String(next));
    } catch {
      return;
    }
  };
  return [share, update];
}

export interface SplitRange {
  now: number;
  min: number;
  max: number;
  whole: number;
}

export interface SplitHandleProps {
  label: string;
  title: string;
  share: number;
  grows: 'left' | 'right';
  measure: (handle: HTMLElement) => SplitRange;
  onChange: (share: number) => void;
  onReset: () => void;
  bar?: 'middle' | 'edge';
  className?: string;
}

export function SplitHandle({ label, title, share, grows, measure, onChange, onReset, bar = 'middle', className }: SplitHandleProps) {
  const sign = grows === 'left' ? -1 : 1;
  const resize = ({ min, max, whole }: SplitRange, size: number) => onChange(Math.min(Math.max(size, min), max) / whole);

  const onPointerDown = (event: PointerEvent<HTMLElement>) => {
    const range = measure(event.currentTarget);
    if (event.button !== 0 || range.max <= range.min) return;
    const start = event.clientX;
    const move = (moved: globalThis.PointerEvent) => resize(range, range.now + sign * (moved.clientX - start));
    followPointer(event, move);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const range = measure(event.currentTarget);
    const sizes: Record<string, number> = {
      ArrowLeft: range.now - sign * KEY_STEP_PX,
      ArrowRight: range.now + sign * KEY_STEP_PX,
      Home: range.min,
      End: range.max,
    };
    const size = sizes[event.key];
    if (size === undefined || range.max <= range.min) return;
    event.preventDefault();
    resize(range, size);
  };

  return (
    <div
      role="separator"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={Math.round(share * 100)}
      title={title}
      onPointerDown={onPointerDown}
      onDoubleClick={onReset}
      onKeyDown={onKeyDown}
      className={cx('absolute inset-y-0 w-4 cursor-ew-resize touch-none text-text-muted hover:text-accent-text', focusRing, className)}>
      <span className={cx('sticky top-1/2 block h-12 w-1 -translate-y-1/2 bg-current', bar === 'middle' && 'mx-auto')} />
    </div>
  );
}

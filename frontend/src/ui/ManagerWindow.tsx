import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { cx, focusRing } from './cx';
import { followPointer } from './followPointer';
import { useMediaQuery } from './useMediaQuery';
import { layoutHeight } from './keyboardRoom';
import { visibleArea } from './visibleArea';

interface Size {
  width: number;
  height: number;
}

const STORAGE_KEY = 'nightdokk:manager-window';
const DEFAULT_SIZE: Size = { width: 576, height: 600 };
const MIN_SIZE: Size = { width: 320, height: 320 };
const EDGE_PX = 8;
const GAP_PX = 8;
const KEY_STEP = 32;
const PHONE = '(max-width: 699px)';
const SHORT = '(max-height: 499px)';
const ROOMY_PX = 400;

function stored(): Size | null {
  try {
    const raw: unknown = JSON.parse(window.sessionStorage.getItem(STORAGE_KEY) ?? 'null');
    if (
      typeof raw === 'object' &&
      raw !== null &&
      'width' in raw &&
      'height' in raw &&
      typeof raw.width === 'number' &&
      typeof raw.height === 'number'
    ) {
      return { width: raw.width, height: raw.height };
    }
  } catch {
    return null;
  }
  return null;
}

function remember(size: Size): void {
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(size));
  } catch {
    return;
  }
}

const shownPage = () => document.querySelector('.workspace-page:last-child');

function contentBox() {
  const page = shownPage()?.querySelector('main');
  if (!page) return { left: 0, right: 0 };
  const { left, right } = page.getBoundingClientRect();
  const { paddingLeft, paddingRight } = window.getComputedStyle(page);
  return { left: left + (parseFloat(paddingLeft) || 0), right: right - (parseFloat(paddingRight) || 0) };
}

function fullSize(area: ReturnType<typeof visibleArea>, right: number, bottom: number): Size {
  const page = shownPage()?.getBoundingClientRect();
  return {
    width: area.width - right - Math.max(page?.left ?? 0, 0) - EDGE_PX,
    height: bottom - Math.max(page?.top ?? 0, area.top) - EDGE_PX,
  };
}

function limits(anchor: DOMRect | undefined, touch: boolean, lastRight = EDGE_PX) {
  const area = visibleArea();
  const topLimit = document.querySelector('.workspace-page:last-child > .page-head-slot')?.getBoundingClientRect().bottom ?? 0;
  const anchorTop = anchor && anchor.width > 0 ? Math.min(anchor.top - GAP_PX, area.bottom - EDGE_PX) : area.bottom - EDGE_PX;
  const belowHead = anchorTop - Math.max(topLimit, area.top) - GAP_PX;
  const maxHeight = anchorTop - area.top - EDGE_PX;
  const right = anchor && anchor.width > 0 ? Math.max(EDGE_PX, area.width - anchor.right) : lastRight;
  return {
    content: contentBox(),
    chatRight: area.width - right,
    full: fullSize(area, right, anchorTop),
    initialHeight: Math.min(DEFAULT_SIZE.height, touch && belowHead < ROOMY_PX ? maxHeight : belowHead),
    max: {
      width: area.width - right - EDGE_PX,
      height: maxHeight,
    },
    right,
    bottom: layoutHeight() - anchorTop,
  };
}

const clamp = (size: Size, max: Size): Size => ({
  width: Math.round(Math.min(Math.max(size.width, MIN_SIZE.width), max.width)),
  height: Math.round(Math.min(Math.max(size.height, MIN_SIZE.height), max.height)),
});

function useAnchorBox(anchor: RefObject<HTMLElement | null>, touch: boolean) {
  const [box, setBox] = useState(() => limits(anchor.current?.getBoundingClientRect(), touch));
  useEffect(() => {
    let frame = 0;
    let last = '';
    let right: number | undefined;
    const follow = () => {
      const next = limits(anchor.current?.getBoundingClientRect(), touch, right);
      right = next.right;
      const key = JSON.stringify(next);
      if (key !== last) {
        last = key;
        setBox(next);
      }
      frame = window.requestAnimationFrame(follow);
    };
    follow();
    return () => window.cancelAnimationFrame(frame);
  }, [anchor, touch]);
  return box;
}

function WidthGrip({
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

export interface ManagerWindowProps {
  anchor: RefObject<HTMLElement | null>;
  label: string;
  full: boolean;
  docked?: boolean;
  onResize: () => void;
  children: ReactNode;
}

const DOCKED_PROPERTY = '--docked-chat';
const DOCKED_GAP_PX = 12;

function useDockedRoom(docked: boolean, room: number) {
  useEffect(() => {
    if (!docked) return;
    const root = document.documentElement.style;
    root.setProperty(DOCKED_PROPERTY, `${String(Math.max(0, Math.round(room)))}px`);
    return () => {
      root.removeProperty(DOCKED_PROPERTY);
    };
  }, [docked, room]);
}

function startingSize(docked: boolean, box: ReturnType<typeof limits>, narrow: boolean): Size {
  if (docked) return { width: (box.content.right - box.content.left) / 2, height: box.full.height };
  return { width: narrow ? MIN_SIZE.width : DEFAULT_SIZE.width, height: box.initialHeight };
}

export function ManagerWindow({ anchor, label, full, docked = false, onResize, children }: ManagerWindowProps) {
  const [preferred, setSize] = useState(() => (docked ? null : stored()));
  const dragged = useRef(false);
  const touch = useMediaQuery('(pointer: coarse)');
  const box = useAnchorBox(anchor, touch);
  const phone = useMediaQuery(PHONE);
  const short = useMediaQuery(SHORT);
  const size = preferred ?? startingSize(docked, box, short && !touch);
  const shown = full ? box.full : clamp(phone ? { ...size, width: box.max.width } : size, box.max);
  const base = full ? shown : size;
  const update = (next: Size) => {
    const clamped = clamp(next, box.max);
    const preference = phone ? { ...clamped, width: size.width } : clamped;
    setSize(preference);
    if (!docked) remember(preference);
    onResize();
  };

  const onPointerDown = (event: PointerEvent<HTMLElement>, axis?: 'width' | 'height') => {
    dragged.current = false;
    const start = { x: event.clientX, y: event.clientY, ...shown };
    const move = (moved: globalThis.PointerEvent) => {
      const dy = start.y - moved.clientY;
      if (axis === 'height' && !dragged.current && Math.abs(dy) < 3) return;
      dragged.current = true;
      update({
        width: axis === 'height' ? base.width : start.width + start.x - moved.clientX,
        height: axis === 'width' ? base.height : start.height + dy,
      });
    };
    followPointer(event, move);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const steps: Record<string, [number, number]> = {
      ArrowLeft: [KEY_STEP, 0],
      ArrowRight: [-KEY_STEP, 0],
      ArrowUp: [0, KEY_STEP],
      ArrowDown: [0, -KEY_STEP],
    };
    const step = steps[event.key];
    if (!step) return;
    event.preventDefault();
    update({ width: phone ? size.width : shown.width + step[0], height: shown.height + step[1] });
  };

  useDockedRoom(docked, box.content.right - (box.chatRight - shown.width) + DOCKED_GAP_PX);

  const style: CSSProperties = { position: 'fixed', right: box.right, bottom: box.bottom, width: shown.width, height: shown.height };
  return createPortal(
    <div role="dialog" aria-label={label} style={style} className="manager-window z-(--layer-window)">
      <button
        type="button"
        aria-label={`Resize height of ${label}`}
        title="Drag up or down, use arrow keys, or click to toggle full height"
        onPointerDown={(event) => onPointerDown(event, 'height')}
        onClick={(event) => {
          if (event.detail && dragged.current) return;
          update({ width: base.width, height: shown.height === box.max.height ? box.initialHeight : box.max.height });
        }}
        onKeyDown={onKeyDown}
        className={cx(
          'absolute -top-2 left-1/2 z-10 grid h-3 w-24 -translate-x-1/2 cursor-ns-resize touch-none items-end justify-items-center text-text-muted hover:text-accent-text',
          focusRing,
        )}>
        <span className="h-1 w-12 bg-current" />
      </button>
      {!phone && <WidthGrip label={label} onPointerDown={(event) => onPointerDown(event, 'width')} onKeyDown={onKeyDown} />}
      {!phone && (
        <button
          type="button"
          aria-label={`Resize ${label}`}
          title="Drag to resize; arrow keys work too"
          onPointerDown={(event) => onPointerDown(event)}
          onKeyDown={onKeyDown}
          className={cx(
            'absolute -top-px -left-px z-10 size-4 cursor-nwse-resize touch-none rounded-tl-overlay border-t-(length:--token-line-width-metric) border-l-(length:--token-line-width-metric) border-border-strong hover:border-highlight-border',
            focusRing,
          )}
        />
      )}
      <div className="flex h-full flex-col overflow-hidden border rounded-overlay border-(--token-overlay-edge) bg-surface-elevated shadow-overlay">
        {children}
      </div>
    </div>,
    document.body,
  );
}

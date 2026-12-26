import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type HTMLAttributes,
  type ReactNode,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { cx } from './cx';
import { layoutHeight } from './keyboardRoom';
import { visibleArea } from './visibleArea';

export interface PopoverProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  open: boolean;
  anchor: RefObject<HTMLElement | null>;
  onClose: () => void;
  children: ReactNode;
  align?: 'start' | 'end';
  matchWidth?: boolean;
  takeFocus?: boolean;
  showWhole?: boolean;
}

const EDGE_PX = 8;
const GAP_PX = 4;
const MAX_HEIGHT_PX = 288;
const MIN_ROOM_PX = 176;

function clippedBy(anchor: HTMLElement): DOMRect {
  const area = visibleArea();
  let box = new DOMRect(0, area.top, window.innerWidth, area.height);
  for (let node = anchor.parentElement; node; node = node.parentElement) {
    const { overflowX, overflowY } = getComputedStyle(node);
    if (overflowX === 'visible' && overflowY === 'visible') continue;
    const rect = node.getBoundingClientRect();
    const left = Math.max(box.left, rect.left);
    const top = Math.max(box.top, rect.top);
    box = new DOMRect(left, top, Math.max(0, Math.min(box.right, rect.right) - left), Math.max(0, Math.min(box.bottom, rect.bottom) - top));
  }
  return box;
}

function outOfView(anchor: HTMLElement): boolean {
  const rect = anchor.getBoundingClientRect();
  const view = clippedBy(anchor);
  return rect.bottom < view.top || rect.top > view.bottom || rect.right < view.left || rect.left > view.right;
}

function place(anchor: HTMLElement, popover: HTMLElement | null, align: 'start' | 'end', matchWidth: boolean): CSSProperties {
  const rect = anchor.getBoundingClientRect();
  const area = visibleArea();
  const below = area.bottom - rect.bottom - EDGE_PX - GAP_PX;
  const above = rect.top - area.top - EDGE_PX - GAP_PX;
  const wanted = popover?.scrollHeight ?? MAX_HEIGHT_PX;
  const up = below < Math.min(wanted, MIN_ROOM_PX) && above > below;
  const width = Math.min(popover?.offsetWidth ?? rect.width, window.innerWidth - 2 * EDGE_PX);
  const left = align === 'end' ? rect.right - width : rect.left;
  return {
    left: Math.max(EDGE_PX, Math.min(left, window.innerWidth - width - EDGE_PX)),
    maxWidth: window.innerWidth - 2 * EDGE_PX,
    maxHeight: Math.min(MAX_HEIGHT_PX * 2, up ? above : below),
    ...(matchWidth ? { minWidth: rect.width } : {}),
    ...(up ? { bottom: layoutHeight() - rect.top + GAP_PX } : { top: rect.bottom + GAP_PX }),
  };
}

function placeWhole(anchor: HTMLElement, popover: HTMLElement): CSSProperties {
  const rect = anchor.getBoundingClientRect();
  const area = visibleArea();
  const height = popover.scrollHeight + popover.offsetHeight - popover.clientHeight;
  const under = rect.bottom + GAP_PX;
  const over = rect.top - GAP_PX - height;
  const lowest = area.bottom - EDGE_PX - height;
  const top = under <= lowest || over < area.top + EDGE_PX ? Math.min(under, lowest) : over;
  return { top: Math.max(area.top + EDGE_PX, top), bottom: undefined, maxHeight: area.height - 2 * EDGE_PX };
}

function useFollowAnchor(
  props: Pick<PopoverProps, 'open' | 'anchor' | 'onClose' | 'align' | 'matchWidth' | 'showWhole'>,
  ref: RefObject<HTMLDivElement | null>,
) {
  const { open, anchor, onClose, align = 'start', matchWidth = false, showWhole = false } = props;
  const [box, setBox] = useState<CSSProperties>({ visibility: 'hidden' });
  useLayoutEffect(() => {
    if (!open) return undefined;
    let frame = 0;
    let last = '';
    const follow = () => {
      const target = anchor.current;
      if (target && outOfView(target)) {
        onClose();
        return;
      }
      if (target) {
        const beside = place(target, ref.current, align, matchWidth);
        const next = showWhole && ref.current ? { ...beside, ...placeWhole(target, ref.current) } : beside;
        const key = JSON.stringify(next);
        if (key !== last) {
          last = key;
          setBox(next);
        }
      }
      frame = window.requestAnimationFrame(follow);
    };
    follow();
    return () => window.cancelAnimationFrame(frame);
  }, [open, anchor, onClose, ref, align, matchWidth, showWhole]);
  return box;
}

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])';

function swallowNextClick(target: EventTarget | null) {
  const swallow = (event: MouseEvent) => {
    if (event.target !== target) return;
    event.preventDefault();
    event.stopPropagation();
  };
  document.addEventListener('click', swallow, { capture: true, once: true });
}

function useClosers(
  { open, anchor, onClose, takeFocus }: Pick<PopoverProps, 'open' | 'anchor' | 'onClose' | 'takeFocus'>,
  ref: RefObject<HTMLDivElement | null>,
) {
  const hadFocus = useRef(false);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      hadFocus.current = hadFocus.current || Boolean(ref.current?.contains(document.activeElement));
      onClose();
    };
    const onDown = (event: PointerEvent) => {
      const target = event.target instanceof Node ? event.target : null;
      if (target && (ref.current?.contains(target) || anchor.current?.contains(target))) return;
      hadFocus.current = false;
      if (target instanceof Element && target.hasAttribute('data-dialog-backdrop')) swallowNextClick(target);
      onClose();
    };
    const onFocusIn = () => {
      hadFocus.current = Boolean(ref.current?.contains(document.activeElement));
    };
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('focusin', onFocusIn);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('focusin', onFocusIn);
    };
  }, [open, anchor, onClose, ref]);
  useEffect(() => {
    if (open && takeFocus) {
      const frame = requestAnimationFrame(() => ref.current?.querySelector<HTMLElement>(FOCUSABLE)?.focus());
      return () => cancelAnimationFrame(frame);
    }
    if (!open && hadFocus.current) anchor.current?.focus();
    if (!open) hadFocus.current = false;
    return undefined;
  }, [open, takeFocus, anchor, ref]);
}

function onTabOut(event: React.KeyboardEvent<HTMLDivElement>, close: () => void, anchor: RefObject<HTMLElement | null>) {
  if (event.key !== 'Tab') return;
  const items = [...event.currentTarget.querySelectorAll<HTMLElement>(FOCUSABLE)];
  const edge = event.shiftKey ? items[0] : items.at(-1);
  if (items.length > 0 && document.activeElement !== edge) return;
  event.preventDefault();
  close();
  anchor.current?.focus();
}

export function Popover({
  open,
  anchor,
  onClose,
  children,
  align,
  matchWidth,
  showWhole,
  takeFocus = true,
  className,
  style,
  ...rest
}: PopoverProps) {
  const ref = useRef<HTMLDivElement>(null);
  const box = useFollowAnchor({ open, anchor, onClose, align, matchWidth, showWhole }, ref);
  useClosers({ open, anchor, onClose, takeFocus }, ref);
  if (!open) return null;
  const root = anchor.current?.closest('[data-popover-root]') ?? document.body;
  return createPortal(
    <div
      {...rest}
      data-popover
      ref={ref}
      onKeyDown={takeFocus ? (event) => onTabOut(event, onClose, anchor) : undefined}
      style={{ position: 'fixed', ...box, ...style }}
      className={cx(
        'z-(--layer-popover) overflow-y-auto overscroll-contain border rounded-overlay border-(--token-overlay-edge) bg-surface-elevated shadow-overlay',
        className,
      )}>
      {children}
    </div>,
    root,
  );
}

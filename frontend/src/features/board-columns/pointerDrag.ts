const MOUSE_SLOP_PX = 5;
const TOUCH_SLOP_PX = 10;
const TOUCH_HOLD_MS = 300;
const SCROLL_EDGE_PX = 80;
const SCROLL_PX_PER_MS = 1.2;

interface Point {
  x: number;
  y: number;
}

export interface PointerDragHandlers {
  onLift: () => void;
  onOver: (element: Element | null) => void;
  onDrop: (element: Element | null) => void;
  onEnd: () => void;
}

export interface PointerDrag {
  isLifted: () => boolean;
  cancel: () => void;
}

function scrollerOf(element: Element): Element | null {
  for (let box = element.parentElement; box; box = box.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(box).overflowY) && box.scrollHeight > box.clientHeight) return box;
  }
  return null;
}

function scrollSpeed(scroller: Element, y: number) {
  const { top, bottom } = scroller.getBoundingClientRect();
  const intoTop = Math.min(1, (top + SCROLL_EDGE_PX - y) / SCROLL_EDGE_PX);
  const intoBottom = Math.min(1, (y - bottom + SCROLL_EDGE_PX) / SCROLL_EDGE_PX);
  if (intoBottom > 0) return intoBottom * SCROLL_PX_PER_MS;
  return intoTop > 0 ? -intoTop * SCROLL_PX_PER_MS : 0;
}

function showPreview(card: HTMLElement) {
  const { left, top, width, height } = card.getBoundingClientRect();
  const preview = card.cloneNode(true) as HTMLElement;
  preview.inert = true;
  preview.setAttribute('aria-hidden', 'true');
  preview.classList.add('pointer-events-none', 'fixed', 'z-(--layer-window)', 'shadow-overlay');
  Object.assign(preview.style, {
    left: `${String(left)}px`,
    top: `${String(top)}px`,
    width: `${String(width)}px`,
    height: `${String(height)}px`,
  });
  document.body.append(preview);
  return preview;
}

function swallowNextClick() {
  const listener = new AbortController();
  const swallow = (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
  };
  window.addEventListener('click', swallow, { capture: true, once: true, signal: listener.signal });
  window.setTimeout(() => listener.abort());
}

export function startPointerDrag(card: HTMLElement, press: PointerEvent, handlers: PointerDragHandlers): PointerDrag {
  const byMouse = press.pointerType === 'mouse';
  const start: Point = { x: press.clientX, y: press.clientY };
  const listeners = new AbortController();
  let point = start;
  let moved = false;
  let preview: HTMLElement | null = null;
  let scroller: Element | null = null;
  let over: Element | null = null;
  let holdTimer = 0;
  let frame = 0;

  const lookUnder = () => {
    const element = document.elementFromPoint(point.x, point.y);
    if (element === over) return;
    over = element;
    handlers.onOver(element);
  };

  const scrollAtEdge = (previous: number) => {
    frame = requestAnimationFrame((now) => {
      const speed = scroller && moved ? scrollSpeed(scroller, point.y) : 0;
      if (speed !== 0) {
        scroller?.scrollBy(0, speed * (now - previous));
        lookUnder();
      }
      scrollAtEdge(now);
    });
  };

  const lift = () => {
    preview = showPreview(card);
    scroller = scrollerOf(card);
    card.setPointerCapture(press.pointerId);
    handlers.onLift();
    scrollAtEdge(performance.now());
  };

  const finish = () => {
    listeners.abort();
    window.clearTimeout(holdTimer);
    cancelAnimationFrame(frame);
    if (!preview) return;
    preview.remove();
    preview = null;
    if (moved) swallowNextClick();
    handlers.onEnd();
  };

  const move = (event: PointerEvent) => {
    if (event.pointerId !== press.pointerId) return;
    if (byMouse && event.buttons === 0) {
      finish();
      return;
    }
    point = { x: event.clientX, y: event.clientY };
    moved ||= Math.hypot(point.x - start.x, point.y - start.y) > (byMouse ? MOUSE_SLOP_PX : TOUCH_SLOP_PX);
    if (!preview && moved) {
      if (!byMouse) {
        finish();
        return;
      }
      lift();
    }
    if (!preview) return;
    preview.style.translate = `${String(point.x - start.x)}px ${String(point.y - start.y)}px`;
    lookUnder();
  };

  const drop = (event: PointerEvent) => {
    if (event.pointerId !== press.pointerId) return;
    if (preview && moved) handlers.onDrop(document.elementFromPoint(point.x, point.y));
    finish();
  };

  const { signal } = listeners;
  window.addEventListener('pointermove', move, { signal });
  window.addEventListener('pointerup', drop, { signal });
  window.addEventListener(
    'pointercancel',
    (event) => {
      if (event.pointerId === press.pointerId) finish();
    },
    { signal },
  );
  window.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== 'Escape') return;
      if (preview) event.preventDefault();
      finish();
    },
    { signal, capture: true },
  );
  window.addEventListener(
    'contextmenu',
    (event) => {
      if (byMouse) finish();
      else event.preventDefault();
    },
    { signal },
  );
  if (!byMouse) holdTimer = window.setTimeout(lift, TOUCH_HOLD_MS);

  return { isLifted: () => preview !== null, cancel: finish };
}

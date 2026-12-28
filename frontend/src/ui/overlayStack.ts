import { useEffect, useRef } from 'react';

interface Overlay {
  order: number;
  onEscape: (event: KeyboardEvent) => void;
}

const stack: Overlay[] = [];
let lastOrder = 0;

function giveEscapeToTop(event: KeyboardEvent) {
  if (event.key !== 'Escape' || event.defaultPrevented) return;
  stack.at(-1)?.onEscape(event);
}

function open(overlay: Overlay) {
  if (stack.length === 0) document.addEventListener('keydown', giveEscapeToTop);
  stack.push(overlay);
  stack.sort((one, other) => one.order - other.order);
}

function close(overlay: Overlay) {
  stack.splice(stack.indexOf(overlay), 1);
  if (stack.length === 0) document.removeEventListener('keydown', giveEscapeToTop);
}

export function useOverlay(isOpen: boolean, onEscape: (event: KeyboardEvent) => void, { atBottom = false } = {}) {
  const latest = useRef(onEscape);
  const order = useRef<number | null>(null);
  useEffect(() => {
    latest.current = onEscape;
  }, [onEscape]);
  useEffect(() => {
    if (!isOpen) {
      order.current = null;
      return undefined;
    }
    order.current ??= atBottom ? 0 : (lastOrder += 1);
    const overlay: Overlay = { order: order.current, onEscape: (event) => latest.current(event) };
    open(overlay);
    return () => close(overlay);
  }, [isOpen, atBottom]);
}

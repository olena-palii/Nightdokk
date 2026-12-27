import { useEffect, useRef } from 'react';

interface Overlay {
  onEscape: (event: KeyboardEvent) => void;
}

const stack: Overlay[] = [];

function giveEscapeToTop(event: KeyboardEvent) {
  if (event.key !== 'Escape' || event.defaultPrevented) return;
  stack.at(-1)?.onEscape(event);
}

function open(overlay: Overlay, atBottom: boolean) {
  if (stack.length === 0) document.addEventListener('keydown', giveEscapeToTop);
  if (atBottom) stack.unshift(overlay);
  else stack.push(overlay);
}

function close(overlay: Overlay) {
  stack.splice(stack.indexOf(overlay), 1);
  if (stack.length === 0) document.removeEventListener('keydown', giveEscapeToTop);
}

export function useOverlay(isOpen: boolean, onEscape: (event: KeyboardEvent) => void, { atBottom = false } = {}) {
  const latest = useRef(onEscape);
  useEffect(() => {
    latest.current = onEscape;
  }, [onEscape]);
  useEffect(() => {
    if (!isOpen) return undefined;
    const overlay: Overlay = { onEscape: (event) => latest.current(event) };
    open(overlay, atBottom);
    return () => close(overlay);
  }, [isOpen, atBottom]);
}

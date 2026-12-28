import { useEffect, useState, type RefObject } from 'react';
import { FOCUSABLE } from './focusable';

export function focusEdge(panel: HTMLElement | null, edge: 'first' | 'last') {
  const items = [...(panel?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])].filter((item) => item.tabIndex >= 0);
  if (edge === 'last') items.reverse();
  for (const item of items) {
    item.focus();
    if (document.activeElement === item) return;
  }
}

export function useDialogFocus(ref: RefObject<HTMLElement | null>) {
  const [opener] = useState(() => document.activeElement);
  useEffect(() => {
    const panel = ref.current;
    if (!panel) return undefined;
    if (!panel.contains(document.activeElement)) panel.focus({ preventScroll: true });
    return () => {
      const focusLost = document.activeElement === null || document.activeElement === document.body;
      if (!panel.isConnected && focusLost && opener instanceof HTMLElement) opener.focus({ preventScroll: true });
    };
  }, [ref, opener]);
}
